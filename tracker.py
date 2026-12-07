import os
import re
import requests
from datetime import datetime, timezone
from urllib.parse import quote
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

    datalayer_price = page.evaluate("""() => {
        if (window.dataLayer) {
            for (const item of window.dataLayer) {
                if (item.ecommerce?.detail?.products?.[0]?.price) return item.ecommerce.detail.products[0].price;
                if (item.ecommerce?.items?.[0]?.price) return item.ecommerce.items[0].price;
            }
        }
        const hiddenPrice = document.querySelector('#ProductPrice, input[name="ProductPrice"], .box-price-present');
        if (hiddenPrice) return hiddenPrice.value || hiddenPrice.innerText;
        return null;
    }""")

    if datalayer_price:
        clean = re.sub(r"[^\d]", "", str(datalayer_price))
        if clean and int(clean) >= 10000:
            return {"title": title, "price": int(clean), "image_url": image_url}

    selectors = [
        ".box-price-present", ".giamsoc-ol-price", ".bs_price strong",
        ".price-one", ".box-price strong", ".product__price--show",
        ".tpt---sale-price", ".st-price-main", "p.price ins .amount", "p.price .amount"
    ]
    for sel in selectors:
        el = page.locator(sel).first
        if el.count() > 0:
            clean = re.sub(r"[^\d]", "", el.inner_text().strip())
            if clean and int(clean) >= 10000:
                return {"title": title, "price": int(clean), "image_url": image_url}

    body_text = page.locator("body").inner_text()
    for m in re.findall(r"(\d{1,3}(?:[.,]\d{3})+)\s*[₫đ]", body_text):
        num = int(re.sub(r"[^\d]", "", m))
        if 50000 <= num <= 200000000:
            return {"title": title, "price": num, "image_url": image_url}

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