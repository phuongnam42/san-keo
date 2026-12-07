import re
import requests
from datetime import datetime, timezone
from supabase import create_client
from playwright.sync_api import sync_playwright

# 1. ĐIỀN THÔNG TIN CỦA MÀY VÀO ĐÂY
SUPABASE_URL = "https://ruyvhyrarpbhojhgernr.supabase.co"
SUPABASE_KEY = "sb_secret_keFXgaqSLaqxjclF-RpY0g_OYelW4ke"  # <-- Dán Secret key Supabase
DISCORD_WEBHOOK_URL = "https://discord.com/api/webhooks/1579541288611610695/KQ23NdNd3ui0qzZURSrlR7J3eIeg3xO7hy9sv6L2HEFNDRMz2Z_66kQMpoF-RFGiFvgw"  # <-- Dán Webhook URL Discord

supabase = create_client(SUPABASE_URL, SUPABASE_KEY)

def send_discord_alert(title, old_price, new_price, lowest_price, url, image_url=None):
    if not DISCORD_WEBHOOK_URL or "discord.com" not in DISCORD_WEBHOOK_URL:
        print("⚠️ Chưa điền đúng link DISCORD_WEBHOOK_URL!")
        return

    diff = old_price - new_price if old_price else 0
    is_all_time_low = new_price <= lowest_price
    status_title = "🔥 CHẠM ĐÁY LỊCH SỬ!" if is_all_time_low else "📉 KÈO GIẢM GIÁ!"
    color = 15548997 if is_all_time_low else 5763719

    embed = {
        "title": f"{status_title} {title}",
        "url": url,
        "color": color,
        "fields": [
            {"name": "💰 Giá mới", "value": f"**{new_price:,}đ**", "inline": True},
            {"name": "🏷️ Giá cũ", "value": f"~~{old_price:,}đ~~ (-{diff:,}đ)", "inline": True},
            {"name": "📊 Đáy lịch sử", "value": f"{lowest_price:,}đ", "inline": True},
        ],
        "footer": {"text": "Hệ thống Săn Kèo Tự Động"}
    }
    if image_url:
        embed["thumbnail"] = {"url": image_url}

    resp = requests.post(DISCORD_WEBHOOK_URL, json={"embeds": [embed]}, timeout=10)
    print(f"📨 Trạng thái gửi Discord: {resp.status_code}")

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
                if (item.ecommerce && item.ecommerce.detail && item.ecommerce.detail.products) {
                    return item.ecommerce.detail.products[0].price;
                }
                if (item.ecommerce && item.ecommerce.items && item.ecommerce.items.length > 0) {
                    return item.ecommerce.items[0].price;
                }
            }
        }
        const hiddenPrice = document.querySelector('#ProductPrice, input[name="ProductPrice"], .box-price-present');
        if (hiddenPrice) {
            return hiddenPrice.value || hiddenPrice.innerText;
        }
        return null;
    }""")

    if datalayer_price:
        clean_price = re.sub(r"[^\d]", "", str(datalayer_price))
        if clean_price and int(clean_price) >= 10000:
            return {"title": title, "price": int(clean_price), "image_url": image_url}

    selectors = [
        ".box-price-present", ".giamsoc-ol-price", ".bs_price strong",
        ".price-one", ".box-price strong", ".product__price--show",
        ".tpt---sale-price", ".st-price-main", "p.price ins .amount", "p.price .amount"
    ]
    for sel in selectors:
        el = page.locator(sel).first
        if el.count() > 0:
            clean_price = re.sub(r"[^\d]", "", el.inner_text().strip())
            if clean_price and int(clean_price) >= 10000:
                return {"title": title, "price": int(clean_price), "image_url": image_url}

    body_text = page.locator("body").inner_text()
    matches = re.findall(r"(\d{1,3}(?:[.,]\d{3})+)\s*[₫đ]", body_text)
    for m in matches:
        num = int(re.sub(r"[^\d]", "", m))
        if 50000 <= num <= 200000000:
            return {"title": title, "price": num, "image_url": image_url}

    raise ValueError("Không tìm thấy giá trên trang này")

def main():
    print("Đang lấy danh sách sản phẩm từ Supabase...")
    products = supabase.table("products").select("*").eq("is_active", True).execute().data
    print(f"Tìm thấy {len(products)} sản phẩm.\n")

    if not products:
        return

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            viewport={"width": 1280, "height": 800}
        )
        page = context.new_page()

        for item in products:
            print(f"--- Đang quét: {item['url']}")
            try:
                data = extract_price_from_page(page, item["url"])
                new_price = data["price"]
                old_price = item["current_price"]
                lowest = item["lowest_price"] or new_price
                highest = item["highest_price"] or new_price

                print(f"✅ {data['title']} | Giá mới: {new_price:,}đ | Giá cũ DB: {old_price}")

                if old_price != new_price:
                    supabase.table("price_history").insert({
                        "product_id": item["id"],
                        "price": new_price
                    }).execute()

                    if old_price and new_price < old_price:
                        print("🔔 Giá giảm! Đang bắn thông báo sang Discord...")
                        send_discord_alert(data["title"], old_price, new_price, lowest, item["url"], data["image_url"])

                supabase.table("products").update({
                    "title": data["title"] or item["title"],
                    "image_url": data["image_url"] or item["image_url"],
                    "current_price": new_price,
                    "lowest_price": min(lowest, new_price),
                    "highest_price": max(highest, new_price),
                    "last_checked_at": datetime.now(timezone.utc).isoformat()
                }).eq("id", item["id"]).execute()

            except Exception as e:
                print(f"❌ Lỗi: {e}\n")

        browser.close()

if __name__ == "__main__":
    main()