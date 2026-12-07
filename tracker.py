import json
import os
import re
import requests
from datetime import datetime, timezone
from urllib.parse import quote, urlparse
from supabase import create_client
from playwright.sync_api import sync_playwright

# Lấy key từ GitHub Secrets (hoặc điền fallback nếu chạy thử ở máy)
SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://ruyvhyrarpbhojhgernr.supabase.co")
SUPABASE_KEY = os.environ.get("SUPABASE_KEY", "sb_secret_keFXgaqSLaqxjclF-RpY0g_OYelW4ke")
DISCORD_WEBHOOK_URL = os.environ.get("DISCORD_WEBHOOK_URL", "https://discord.com/api/webhooks/1579541288611610695/KQ23NdNd3ui0qzZURSrlR7J3eIeg3xO7hy9sv6L2HEFNDRMz2Z_66kQMpoF-RFGiFvgw")

supabase = create_client(SUPABASE_URL, SUPABASE_KEY)

def send_discord_embed(embed: dict):
    if not DISCORD_WEBHOOK_URL or "discord.com" not in DISCORD_WEBHOOK_URL:
        return
    requests.post(DISCORD_WEBHOOK_URL, json={"embeds": [embed]}, timeout=10)

NOISE_KEYWORDS = ("trả góp", "/tháng", "voucher", "giảm thêm")


def _has_noise(text: str) -> bool:
    lowered = text.lower()
    return any(kw in lowered for kw in NOISE_KEYWORDS)


def _parse_vnd_price(raw, min_price: int = 10000, max_price: int = 500000000):
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        num = int(round(raw))
        return num if min_price <= num <= max_price else None

    text = str(raw).strip()
    if not text or _has_noise(text):
        return None

    # Handle decimal strings like "680000.00" or "680000,00" without appending fractional zeros
    decimal_match = re.match(r"^(\d+)[.,](\d{1,2})(?:\s*[₫đvnd]*)?$", text, re.IGNORECASE)
    if decimal_match:
        num = int(decimal_match.group(1))
        return num if min_price <= num <= max_price else None

    clean = re.sub(r"[^\d]", "", text)
    if not clean:
        return None
    num = int(clean)
    return num if min_price <= num <= max_price else None


def _extract_datalayer_and_hidden_price(page, min_price: int = 10000):
    raw = page.evaluate("""() => {
        if (window.dataLayer) {
            for (const item of window.dataLayer) {
                if (item.ecommerce?.detail?.products?.[0]?.price) return item.ecommerce.detail.products[0].price;
                if (item.ecommerce?.items?.[0]?.price) return item.ecommerce.items[0].price;
            }
        }
        const hiddenPrice = document.querySelector('#ProductPrice, input[name="ProductPrice"]');
        if (hiddenPrice) return hiddenPrice.value || hiddenPrice.innerText;
        return null;
    }""")
    return _parse_vnd_price(raw, min_price=min_price)


def _extract_product_offer_price(node, min_price: int = 10000):
    if isinstance(node, list):
        for item in node:
            found = _extract_product_offer_price(item, min_price=min_price)
            if found is not None:
                return found
        return None

    if not isinstance(node, dict):
        return None

    node_type = node.get("@type")
    is_product = node_type == "Product" or (isinstance(node_type, list) and "Product" in node_type)
    if is_product and "offers" in node:
        offers = node["offers"]
        offer_list = offers if isinstance(offers, list) else [offers]
        for offer in offer_list:
            if not isinstance(offer, dict):
                continue
            for key in ("price", "lowPrice"):
                parsed = _parse_vnd_price(offer.get(key), min_price=min_price)
                if parsed is not None:
                    return parsed

    if "@graph" in node:
        found = _extract_product_offer_price(node["@graph"], min_price=min_price)
        if found is not None:
            return found

    return None


def _extract_json_ld_price(page, min_price: int = 10000):
    scripts = page.locator('script[type="application/ld+json"]')
    count = scripts.count()
    for i in range(count):
        try:
            raw_json = scripts.nth(i).inner_text().strip()
            if not raw_json:
                continue
            data = json.loads(raw_json)
            found = _extract_product_offer_price(data, min_price=min_price)
            if found is not None:
                return found
        except Exception:
            continue
    return None


def _extract_first_selector_price(page, selectors: list[str], min_price: int = 10000):
    for sel in selectors:
        locator = page.locator(sel)
        count = min(locator.count(), 5)
        for i in range(count):
            el = locator.nth(i)
            try:
                if not el.is_visible():
                    continue
                text = el.inner_text().strip()
                parsed = _parse_vnd_price(text, min_price=min_price)
                if parsed is not None:
                    return parsed
            except Exception:
                continue
    return None


def extract_price_from_page(page, url: str):
    page.goto(url, wait_until="domcontentloaded", timeout=30000)
    page.wait_for_timeout(3000)

    title = page.title()
    h1 = page.locator("h1").first
    if h1.count() > 0 and h1.inner_text().strip():
        title = h1.inner_text().strip()

    image_url = None
    og_img = page.locator('meta[property="og:image"]').first
    if og_img.count() > 0:
        image_url = og_img.get_attribute("content")

    domain = urlparse(url).netloc.lower()
    tgdd_selectors = [".box-price-present", ".giamsoc-ol-price", ".price-one", ".bs_price strong", ".box-price strong"]
    cps_selectors = [".tpt---sale-price", ".product__price--show"]
    fpt_selectors = [".st-price-main", '[data-testid="price"]']
    woo_selectors = ["p.price ins .amount", ".summary .price ins .amount", "p.price .amount", ".summary .price .amount"]

    price = None

    if "thegioididong.com" in domain or "dienmayxanh.com" in domain:
        price = _extract_datalayer_and_hidden_price(page)
        if price is None:
            price = _extract_first_selector_price(page, tgdd_selectors)
    elif "cellphones.com.vn" in domain:
        price = _extract_first_selector_price(page, cps_selectors)
        if price is None:
            price = _extract_json_ld_price(page)
    elif "fptshop.com.vn" in domain:
        price = _extract_first_selector_price(page, fpt_selectors)
        if price is None:
            price = _extract_json_ld_price(page)
    elif any(host in domain for host in ("nshopvn.com", "hshop.vn", "linhkien1993.com")):
        price = _extract_first_selector_price(page, woo_selectors, min_price=1000)
        if price is None:
            price = _extract_json_ld_price(page, min_price=1000)

    # Fallback cho các trang khác hoặc khi rule chính của site không khớp
    if price is None:
        price = _extract_json_ld_price(page)
    if price is None:
        price = _extract_datalayer_and_hidden_price(page)
    if price is None:
        all_selectors = tgdd_selectors + cps_selectors + fpt_selectors + woo_selectors
        price = _extract_first_selector_price(page, all_selectors, min_price=1000)
    if price is None:
        body_text = page.locator("body").inner_text()
        for line in body_text.splitlines():
            if _has_noise(line):
                continue
            for m in re.findall(r"(\d{1,3}(?:[.,]\d{3})+)\s*[₫đ]", line):
                parsed = _parse_vnd_price(m, min_price=50000, max_price=200000000)
                if parsed is not None:
                    price = parsed
                    break
            if price is not None:
                break

    if price is not None:
        return {"title": title, "price": price, "image_url": image_url}

    raise ValueError("Không tìm thấy giá")

def run_watchlist(page):
    """Luồng 1: Canh giá theo danh sách link chỉ định"""
    products = supabase.table("products").select("*").eq("is_active", True).execute().data
    print(f"=== [1] CANH LINK CHỈ ĐỊNH ({len(products)} món) ===")

    for item in products:
        try:
            data = extract_price_from_page(page, item["url"])
            new_price = data["price"]
            old_price = item["current_price"]
            lowest = item["lowest_price"] or new_price
            highest = item["highest_price"] or new_price

            print(f"✅ {data['title']} | Mới: {new_price:,}đ | Cũ: {old_price}")

            if old_price != new_price:
                supabase.table("price_history").insert({"product_id": item["id"], "price": new_price}).execute()
                if old_price and new_price < old_price:
                    diff = old_price - new_price
                    is_low = new_price <= lowest
                    embed = {
                        "title": f"{'🔥 CHẠM ĐÁY LỊCH SỬ!' if is_low else '📉 KÈO GIẢM GIÁ!'} {data['title']}",
                        "url": item["url"],
                        "color": 15548997 if is_low else 5763719,
                        "fields": [
                            {"name": "💰 Giá mới", "value": f"**{new_price:,}đ**", "inline": True},
                            {"name": "🏷️ Giá cũ", "value": f"~~{old_price:,}đ~~ (-{diff:,}đ)", "inline": True},
                            {"name": "📊 Đáy lịch sử", "value": f"{min(lowest, new_price):,}đ", "inline": True},
                        ]
                    }
                    if data["image_url"]:
                        embed["thumbnail"] = {"url": data["image_url"]}
                    send_discord_embed(embed)

            supabase.table("products").update({
                "title": data["title"] or item["title"],
                "image_url": data["image_url"] or item["image_url"],
                "current_price": new_price,
                "lowest_price": min(lowest, new_price),
                "highest_price": max(highest, new_price),
                "last_checked_at": datetime.now(timezone.utc).isoformat()
            }).eq("id", item["id"]).execute()

            # Kiểm tra ngưỡng giá mục tiêu trong bảng alerts
            alerts = (
                supabase.table("alerts")
                .select("*")
                .eq("product_id", item["id"])
                .eq("is_triggered", False)
                .execute()
                .data
            )
            for alert in alerts:
                target_price = alert.get("target_price")
                if target_price is not None and new_price <= target_price:
                    saved = target_price - new_price
                    target_embed = {
                        "title": f"🎯 CHẠM GIÁ MỤC TIÊU! {data['title']}",
                        "url": item["url"],
                        "color": 16753920,
                        "fields": [
                            {"name": "💰 Giá hiện tại", "value": f"**{new_price:,}đ**", "inline": True},
                            {"name": "🎯 Giá mục tiêu", "value": f"{target_price:,}đ", "inline": True},
                            {"name": "🔥 Rẻ hơn mục tiêu", "value": f"-{saved:,}đ" if saved > 0 else "Đúng giá mục tiêu", "inline": True},
                            {"name": "📊 Đáy lịch sử", "value": f"{min(lowest, new_price):,}đ", "inline": True},
                        ],
                    }
                    if data["image_url"]:
                        target_embed["thumbnail"] = {"url": data["image_url"]}
                    send_discord_embed(target_embed)
                    supabase.table("alerts").update({"is_triggered": True}).eq("id", alert["id"]).execute()
                    print(f"🎯 Đã chạm giá mục tiêu ({target_price:,}đ) cho {data['title']}")
        except Exception as e:
            print(f"❌ Lỗi quét {item['url']}: {e}")

def run_radar():
    """Luồng 2: Radar tự quét tin rao mới theo từ khóa trên Chợ Tốt"""
    keywords = supabase.table("radar_keywords").select("*").eq("is_active", True).execute().data
    print(f"\n=== [2] RADAR QUÉT TỪ KHÓA ({len(keywords)} từ khóa) ===")

    for kw in keywords:
        q = kw["keyword"]
        max_p = kw["max_price"]
        # API tìm kiếm công khai cực nhanh của Chợ Tốt
        api_url = f"https://gateway.chotot.com/v1/public/ad-listing?q={quote(q)}&limit=10&st=s,k"
        try:
            ads = requests.get(api_url, timeout=15).json().get("ads", [])
            for ad in ads:
                list_id = ad.get("list_id")
                price = ad.get("price", 0)
                subject = ad.get("subject", "")
                deal_url = f"https://www.chotot.com/{list_id}.htm"
                area = ad.get("area_name", "")
                region = ad.get("region_name", "")

                if max_p and (price <= 0 or price > max_p):
                    continue

                # Kiểm tra xem kèo này đã từng báo chưa
                seen = supabase.table("seen_deals").select("deal_url").eq("deal_url", deal_url).execute().data
                if seen:
                    continue

                # Lưu vào danh sách đã thấy và bắn Discord
                supabase.table("seen_deals").insert({"deal_url": deal_url}).execute()
                print(f"🎯 Kèo mới [{q}]: {subject} - {price:,}đ")

                embed = {
                    "title": f"🎯 RADAR PHÁT HIỆN: {subject}",
                    "url": deal_url,
                    "color": 3447003,
                    "fields": [
                        {"name": "💰 Giá bán", "value": f"**{price:,}đ**" if price else "Thỏa thuận", "inline": True},
                        {"name": "📍 Khu vực", "value": f"{area}, {region}", "inline": True},
                        {"name": "🔑 Từ khóa", "value": f"`{q}`", "inline": True},
                    ]
                }
                if ad.get("image"):
                    embed["thumbnail"] = {"url": ad["image"]}
                send_discord_embed(embed)
        except Exception as e:
            print(f"❌ Lỗi Radar '{q}': {e}")

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            viewport={"width": 1280, "height": 800}
        )
        page = context.new_page()
        run_watchlist(page)
        browser.close()

    run_radar()

if __name__ == "__main__":
    main()