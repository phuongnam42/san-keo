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
ADMIN_USER_ID = os.environ.get("ADMIN_USER_ID", "")

supabase = create_client(SUPABASE_URL, SUPABASE_KEY)
user_webhooks: dict[str, str] = {}


def load_user_webhooks() -> dict[str, str]:
    global user_webhooks
    try:
        rows = supabase.table("user_settings").select("user_id, discord_webhook_url").execute().data or []
        user_webhooks = {
            row["user_id"]: row["discord_webhook_url"]
            for row in rows
            if row.get("user_id") and row.get("discord_webhook_url")
        }
        print(f"🔑 Đã tải {len(user_webhooks)} Webhook Discord riêng của user.")
    except Exception as e:
        print(f"⚠️ Không thể tải user_settings: {e}")
        user_webhooks = {}
    return user_webhooks


def send_discord_for_user(user_id: str | None, embed: dict):
    webhook = user_webhooks.get(user_id) if user_id else None
    if not webhook:
        if user_id is None or (ADMIN_USER_ID and user_id == ADMIN_USER_ID):
            webhook = DISCORD_WEBHOOK_URL
        else:
            return
    if not webhook or "discord.com" not in webhook:
        return
    try:
        requests.post(webhook, json={"embeds": [embed]}, timeout=10)
    except Exception as e:
        print(f"⚠️ Lỗi gửi Discord ({user_id}): {e}")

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
    """Luồng 1: Canh giá theo danh sách link chỉ định (gom nhóm theo URL để tối ưu tốc độ)"""
    products = supabase.table("products").select("*").eq("is_active", True).execute().data
    grouped: dict[str, list[dict]] = {}
    for item in products:
        grouped.setdefault(item["url"], []).append(item)

    print(f"=== [1] CANH LINK CHỈ ĐỊNH ({len(products)} món / {len(grouped)} URL duy nhất) ===")

    for url, items in grouped.items():
        try:
            data = extract_price_from_page(page, url)
            new_price = data["price"]
            print(f"✅ {data['title']} | Mới: {new_price:,}đ ({len(items)} user)")
        except Exception as e:
            print(f"❌ Lỗi quét {url}: {e}")
            continue

        for item in items:
            try:
                user_id = item.get("user_id")
                old_price = item["current_price"]
                lowest = item["lowest_price"] or new_price
                highest = item["highest_price"] or new_price

                if old_price != new_price:
                    supabase.table("price_history").insert({"product_id": item["id"], "price": new_price}).execute()
                    if old_price and new_price < old_price:
                        diff = old_price - new_price
                        is_low = new_price <= lowest
                        embed = {
                            "title": f"{'🔥 CHẠM ĐÁY LỊCH SỬ!' if is_low else '📉 KÈO GIẢM GIÁ!'} {data['title']}",
                            "url": url,
                            "color": 15548997 if is_low else 5763719,
                            "fields": [
                                {"name": "💰 Giá mới", "value": f"**{new_price:,}đ**", "inline": True},
                                {"name": "🏷️ Giá cũ", "value": f"~~{old_price:,}đ~~ (-{diff:,}đ)", "inline": True},
                                {"name": "📊 Đáy lịch sử", "value": f"{min(lowest, new_price):,}đ", "inline": True},
                            ]
                        }
                        if data["image_url"]:
                            embed["thumbnail"] = {"url": data["image_url"]}
                        send_discord_for_user(user_id, embed)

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
                            "url": url,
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
                        send_discord_for_user(alert.get("user_id") or user_id, target_embed)
                        supabase.table("alerts").update({"is_triggered": True}).eq("id", alert["id"]).execute()
                        print(f"🎯 Đã chạm giá mục tiêu ({target_price:,}đ) cho {data['title']}")
            except Exception as e:
                print(f"❌ Lỗi cập nhật {url} (item {item.get('id')}): {e}")

def _scoped_deal_key(deal_url: str, user_id: str | None = None) -> str:
    return f"{user_id}_{deal_url}" if user_id else deal_url


def _is_deal_seen(deal_url: str, user_id: str | None = None) -> bool:
    key = _scoped_deal_key(deal_url, user_id)
    seen = supabase.table("seen_deals").select("deal_url").eq("deal_url", key).execute().data
    return bool(seen)


def _record_seen_deal(
    deal_url: str,
    title: str | None = None,
    price: int | None = None,
    original_price: int | None = None,
    discount_percent: int | None = None,
    source: str | None = None,
    image_url: str | None = None,
    user_id: str | None = None,
):
    key = _scoped_deal_key(deal_url, user_id)
    payload: dict = {"deal_url": key}
    if title:
        payload["title"] = title
    if price is not None:
        payload["price"] = price
    if original_price is not None:
        payload["original_price"] = original_price
    if discount_percent is not None:
        payload["discount_percent"] = discount_percent
    if source:
        payload["source"] = source
    if image_url:
        payload["image_url"] = image_url

    try:
        supabase.table("seen_deals").insert(payload).execute()
    except Exception:
        # Fallback khi bảng seen_deals chỉ có cột deal_url tối giản
        supabase.table("seen_deals").insert({"deal_url": key}).execute()


def scrape_deals_from_page(page, url: str) -> list[dict]:
    """Quét danh sách thẻ sản phẩm (Tên, Giá bán, Giá gốc, % giảm, Ảnh, Link) trên trang khuyến mãi/tìm kiếm."""
    page.goto(url, wait_until="domcontentloaded", timeout=35000)
    page.wait_for_timeout(3000)
    page.evaluate("window.scrollTo(0, Math.min(document.body.scrollHeight, 1600))")
    page.wait_for_timeout(1200)

    raw_cards = page.evaluate("""() => {
        const cardSelectors = [
            'li.item', '.listproduct li.item', '.flashsale-item', '.item-product',
            '.product-info-container', '.product-item', '.cate-pro-short li',
            'li.product', '.products .product', '.product-small',
            '[class*="product-card"]', '[class*="deal-item"]'
        ];
        const cards = new Set();
        for (const sel of cardSelectors) {
            document.querySelectorAll(sel).forEach(el => cards.add(el));
        }

        const results = [];
        const seenUrls = new Set();

        for (const card of cards) {
            const linkEl = card.querySelector('a[href]');
            if (!linkEl) continue;
            const href = linkEl.href;
            if (!href || href.startsWith('javascript:') || seenUrls.has(href)) continue;

            const titleEl = card.querySelector('h3, h2, .product__name, .woocommerce-loop-product__title, .name, [class*="name"], [class*="title"]');
            const title = (titleEl?.innerText || linkEl.getAttribute('title') || linkEl.innerText || '').trim().split('\\n')[0].trim();
            if (!title || title.length < 4) continue;

            const priceEl = card.querySelector('strong.price, .price-current, .tpt---sale-price, .product__price--show, ins .amount, .price .amount, .price, [class*="price-sale"], [class*="special-price"]');
            const oldPriceEl = card.querySelector('.price-old, .old-price, del .amount, del, .product__price--through, [class*="old-price"], [class*="price-old"]');
            const discountEl = card.querySelector('.percent, .discount, .onsale, [class*="percent"], [class*="discount"]');
            const imgEl = card.querySelector('img');

            const imageUrl = imgEl ? (imgEl.getAttribute('data-src') || imgEl.getAttribute('data-original') || imgEl.src || '') : '';
            seenUrls.add(href);
            results.push({
                title,
                deal_url: href,
                price_text: priceEl ? priceEl.innerText.trim() : '',
                old_price_text: oldPriceEl ? oldPriceEl.innerText.trim() : '',
                discount_text: discountEl ? discountEl.innerText.trim() : '',
                image_url: imageUrl && imageUrl.startsWith('http') ? imageUrl : null,
            });
        }
        return results.slice(0, 60);
    }""")

    parsed_deals: list[dict] = []
    for card in raw_cards or []:
        price = _parse_vnd_price(card.get("price_text"), min_price=1000)
        if price is None:
            continue

        original_price = _parse_vnd_price(card.get("old_price_text"), min_price=1000)
        discount_percent = 0
        if original_price and original_price > price:
            discount_percent = round((original_price - price) * 100 / original_price)
        else:
            m = re.search(r"(\d{1,2})\s*%", card.get("discount_text") or "")
            if m:
                discount_percent = int(m.group(1))
                if 0 < discount_percent < 100:
                    original_price = round(price / (1 - discount_percent / 100))

        parsed_deals.append({
            "title": card["title"],
            "deal_url": card["deal_url"],
            "price": price,
            "original_price": original_price,
            "discount_percent": discount_percent,
            "image_url": card.get("image_url"),
        })

    return parsed_deals


def run_hunt_sources(page):
    """Luồng 2: Quét các nguồn săn kèo được bật trong bảng hunt_sources (có cache theo URL)"""
    sources = supabase.table("hunt_sources").select("*").execute().data
    print(f"\n=== [2] NGUỒN SĂN KÈO ({len(sources)} nguồn) ===")
    scraped_cache: dict[str, list[dict]] = {}

    for src in sources:
        user_id = src.get("user_id")
        name = src.get("name") or src.get("url") or "Nguồn săn"
        source_type = src.get("source_type") or "custom_web"
        is_active = bool(src.get("is_active"))
        min_discount = int(src.get("min_discount") or 40)
        url = src.get("url") or ""

        if not is_active:
            print(f"⏸️ Bỏ qua '{name}' ({source_type}) vì đang tắt.")
            continue

        if source_type == "chotot_auto":
            print(f"🔍 Đang quét đại trà Chợ Tốt: {name}...")
            api_url = "https://gateway.chotot.com/v1/public/ad-listing?region_v2=12000&limit=15&st=s,k"
            try:
                ads = requests.get(api_url, timeout=15).json().get("ads", [])
                for ad in ads:
                    list_id = ad.get("list_id")
                    price = ad.get("price", 0)
                    subject = ad.get("subject", "")
                    if not list_id or not subject or price <= 0:
                        continue
                    deal_url = f"https://www.chotot.com/{list_id}.htm"
                    if _is_deal_seen(deal_url, user_id):
                        continue

                    image_url = ad.get("image")
                    _record_seen_deal(
                        deal_url,
                        title=subject,
                        price=price,
                        source=name,
                        image_url=image_url,
                        user_id=user_id,
                    )
                    embed = {
                        "title": f"📢 CHỢ TỐT MỚI: {subject}",
                        "url": deal_url,
                        "color": 3447003,
                        "fields": [
                            {"name": "💰 Giá bán", "value": f"**{price:,}đ**", "inline": True},
                            {"name": "📍 Nguồn", "value": name, "inline": True},
                        ],
                    }
                    if image_url:
                        embed["thumbnail"] = {"url": image_url}
                    send_discord_for_user(user_id, embed)
            except Exception as e:
                print(f"❌ Lỗi quét Chợ Tốt đại trà: {e}")
            continue

        if not url:
            continue

        print(f"🌐 Đang quét '{name}' (Giảm >= {min_discount}%): {url}")
        try:
            if url not in scraped_cache:
                scraped_cache[url] = scrape_deals_from_page(page, url)
            deals = scraped_cache[url]
            matched = 0
            for deal in deals:
                if deal["discount_percent"] < min_discount:
                    continue
                if _is_deal_seen(deal["deal_url"], user_id):
                    continue

                matched += 1
                _record_seen_deal(
                    deal["deal_url"],
                    title=deal["title"],
                    price=deal["price"],
                    original_price=deal["original_price"],
                    discount_percent=deal["discount_percent"],
                    source=name,
                    image_url=deal["image_url"],
                    user_id=user_id,
                )
                print(f"🔥 Kèo -{deal['discount_percent']}%: {deal['title']} | {deal['price']:,}đ")

                fields = [
                    {"name": "💰 Giá sale", "value": f"**{deal['price']:,}đ**", "inline": True},
                    {"name": "📉 Giảm giá", "value": f"**-{deal['discount_percent']}%**", "inline": True},
                    {"name": "🌐 Nguồn", "value": name, "inline": True},
                ]
                if deal["original_price"]:
                    fields.insert(1, {"name": "🏷️ Giá gốc", "value": f"~~{deal['original_price']:,}đ~~", "inline": True})

                embed = {
                    "title": f"🔥 KÈO GIẢM -{deal['discount_percent']}% | {deal['title']}",
                    "url": deal["deal_url"],
                    "color": 15548997,
                    "fields": fields,
                }
                if deal["image_url"]:
                    embed["thumbnail"] = {"url": deal["image_url"]}
                send_discord_for_user(user_id, embed)
            print(f"✅ '{name}': quét {len(deals)} thẻ, bắt được {matched} kèo mới.")
        except Exception as e:
            print(f"❌ Lỗi quét nguồn '{name}': {e}")


def run_radar(page):
    """Luồng 3: Radar tự quét theo tên sản phẩm / từ khóa chính xác trong bảng radar_keywords"""
    keywords = supabase.table("radar_keywords").select("*").eq("is_active", True).execute().data
    print(f"\n=== [3] RADAR QUÉT TỪ KHÓA ({len(keywords)} từ khóa) ===")

    for kw in keywords:
        user_id = kw.get("user_id")
        q = kw["keyword"]
        max_p = kw["max_price"]
        src = (kw.get("source") or "chotot").lower()

        if src in ("chotot", "all"):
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
                    if _is_deal_seen(deal_url, user_id):
                        continue

                    image_url = ad.get("image")
                    _record_seen_deal(
                        deal_url,
                        title=subject,
                        price=price,
                        source="Chợ Tốt",
                        image_url=image_url,
                        user_id=user_id,
                    )
                    print(f"🎯 Kèo Chợ Tốt [{q}]: {subject} - {price:,}đ")

                    embed = {
                        "title": f"🎯 RADAR CHỢ TỐT: {subject}",
                        "url": deal_url,
                        "color": 3447003,
                        "fields": [
                            {"name": "💰 Giá bán", "value": f"**{price:,}đ**" if price else "Thỏa thuận", "inline": True},
                            {"name": "📍 Khu vực", "value": f"{area}, {region}", "inline": True},
                            {"name": "🔑 Từ khóa", "value": f"`{q}`", "inline": True},
                        ],
                    }
                    if image_url:
                        embed["thumbnail"] = {"url": image_url}
                    send_discord_for_user(user_id, embed)
            except Exception as e:
                print(f"❌ Lỗi Radar Chợ Tốt '{q}': {e}")

        if src in ("tgdd_flashsale", "tgdd", "all"):
            search_url = f"https://www.thegioididong.com/tim-kiem?key={quote(q)}"
            try:
                deals = scrape_deals_from_page(page, search_url)
                for deal in deals[:10]:
                    price = deal["price"]
                    if max_p and price > max_p:
                        continue
                    if _is_deal_seen(deal["deal_url"], user_id):
                        continue

                    _record_seen_deal(
                        deal["deal_url"],
                        title=deal["title"],
                        price=price,
                        original_price=deal["original_price"],
                        discount_percent=deal["discount_percent"],
                        source="TGDĐ / ĐMX",
                        image_url=deal["image_url"],
                        user_id=user_id,
                    )
                    print(f"🎯 Kèo Web [{q}]: {deal['title']} - {price:,}đ")

                    embed = {
                        "title": f"🎯 RADAR TGDĐ: {deal['title']}",
                        "url": deal["deal_url"],
                        "color": 5763719,
                        "fields": [
                            {"name": "💰 Giá bán", "value": f"**{price:,}đ**", "inline": True},
                            {"name": "🔑 Từ khóa", "value": f"`{q}`", "inline": True},
                        ],
                    }
                    if deal["image_url"]:
                        embed["thumbnail"] = {"url": deal["image_url"]}
                    send_discord_for_user(user_id, embed)
            except Exception as e:
                print(f"❌ Lỗi Radar Web '{q}': {e}")


def main():
    load_user_webhooks()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            viewport={"width": 1280, "height": 800}
        )
        page = context.new_page()
        run_watchlist(page)
        run_hunt_sources(page)
        run_radar(page)
        browser.close()


if __name__ == "__main__":
    main()