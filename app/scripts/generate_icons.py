from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

APP_DIR = Path(__file__).resolve().parent.parent
BUILD_DIR = APP_DIR / "build"
PUBLIC_DIR = APP_DIR / "public"
ANDROID_RES_DIR = APP_DIR / "android" / "app" / "src" / "main" / "res"

BG_COLOR = (9, 9, 11, 255)          # #09090B
BORDER_COLOR = (39, 39, 42, 255)    # #27272A
AMBER = (245, 158, 11, 255)         # #F59E0B
AMBER_SOFT = (245, 158, 11, 105)
AMBER_RING = (245, 158, 11, 145)
AMBER_GLOW = (245, 158, 11, 70)
HIGHLIGHT = (254, 243, 199, 255)    # #FEF3C7 subtle core highlight


def draw_emblem(size: int, padding_ratio: float = 0.0) -> Image.Image:
    """Draw transparent radar-crosshair + lightning bolt emblem."""
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    glow_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))

    cx = size / 2
    cy = size / 2
    usable = size * (1.0 - 2.0 * padding_ratio)

    # Outer radar ring
    r_outer = usable * 0.35
    r_inner = usable * 0.23
    stroke_outer = max(2, round(usable * 0.024))
    stroke_inner = max(2, round(usable * 0.015))

    # Glow layer
    gd = ImageDraw.Draw(glow_layer)
    gd.ellipse(
        [cx - r_outer, cy - r_outer, cx + r_outer, cy + r_outer],
        outline=AMBER_GLOW,
        width=stroke_outer * 3,
    )

    # Lightning bolt polygon (minimalist, geometric)
    bolt_scale = usable * 0.31
    bolt_pts = [
        (cx + bolt_scale * 0.14, cy - bolt_scale * 0.78),
        (cx - bolt_scale * 0.48, cy + bolt_scale * 0.08),
        (cx - bolt_scale * 0.02, cy + bolt_scale * 0.08),
        (cx - bolt_scale * 0.14, cy + bolt_scale * 0.78),
        (cx + bolt_scale * 0.48, cy - bolt_scale * 0.08),
        (cx + bolt_scale * 0.02, cy - bolt_scale * 0.08),
    ]
    gd.polygon(bolt_pts, fill=(245, 158, 11, 120))
    glow_layer = glow_layer.filter(ImageFilter.GaussianBlur(radius=max(2, usable * 0.045)))
    canvas = Image.alpha_composite(canvas, glow_layer)

    # Crisp foreground shapes
    d = ImageDraw.Draw(canvas)
    d.ellipse(
        [cx - r_outer, cy - r_outer, cx + r_outer, cy + r_outer],
        outline=AMBER_RING,
        width=stroke_outer,
    )
    d.ellipse(
        [cx - r_inner, cy - r_inner, cx + r_inner, cy + r_inner],
        outline=AMBER_SOFT,
        width=stroke_inner,
    )

    # 4 cardinal crosshair ticks
    tick_len = usable * 0.075
    tick_gap = r_outer - tick_len * 0.35
    tick_w = max(2, round(usable * 0.022))
    # Top, Bottom, Left, Right
    d.line([(cx, cy - tick_gap - tick_len), (cx, cy - tick_gap)], fill=AMBER, width=tick_w)
    d.line([(cx, cy + tick_gap), (cx, cy + tick_gap + tick_len)], fill=AMBER, width=tick_w)
    d.line([(cx - tick_gap - tick_len, cy), (cx - tick_gap, cy)], fill=AMBER, width=tick_w)
    d.line([(cx + tick_gap, cy), (cx + tick_gap + tick_len, cy)], fill=AMBER, width=tick_w)

    # Lightning bolt
    d.polygon(bolt_pts, fill=AMBER)

    # Subtle inner bright accent on top half of bolt
    inner_bolt = [
        (cx + bolt_scale * 0.09, cy - bolt_scale * 0.56),
        (cx - bolt_scale * 0.28, cy - bolt_scale * 0.02),
        (cx + bolt_scale * 0.02, cy - bolt_scale * 0.02),
    ]
    d.polygon(inner_bolt, fill=HIGHLIGHT)

    return canvas


def create_squircle_icon(size: int) -> Image.Image:
    """Render squircle icon at 2x supersampling and downscale."""
    hi = size * 2
    img = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))

    # Rounded square mask & background
    margin = round(hi * 0.035)
    radius = round(hi * 0.22)
    border_w = max(2, round(hi * 0.012))

    bg = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    bd = ImageDraw.Draw(bg)
    bd.rounded_rectangle(
        [margin, margin, hi - margin, hi - margin],
        radius=radius,
        fill=BG_COLOR,
        outline=BORDER_COLOR,
        width=border_w,
    )

    # Subtle inner top sheen
    sheen = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sheen)
    sd.rounded_rectangle(
        [margin + border_w, margin + border_w, hi - margin - border_w, hi - margin - border_w],
        radius=max(4, radius - border_w),
        outline=(255, 255, 255, 14),
        width=max(1, border_w // 2),
    )

    emblem = draw_emblem(hi, padding_ratio=0.04)
    img = Image.alpha_composite(bg, sheen)
    img = Image.alpha_composite(img, emblem)
    return img.resize((size, size), Image.Resampling.LANCZOS)


def create_square_android_icon(size: int, round_mask: bool = False) -> Image.Image:
    hi = size * 2
    base = Image.new("RGBA", (hi, hi), BG_COLOR)
    emblem = draw_emblem(hi, padding_ratio=0.02)
    composed = Image.alpha_composite(base, emblem)

    if round_mask:
        mask = Image.new("L", (hi, hi), 0)
        md = ImageDraw.Draw(mask)
        md.ellipse([0, 0, hi - 1, hi - 1], fill=255)
        out = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
        out.paste(composed, (0, 0), mask)
        composed = out

    return composed.resize((size, size), Image.Resampling.LANCZOS)


def main():
    BUILD_DIR.mkdir(parents=True, exist_ok=True)
    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Master 1024x1024 + Electron icons
    master = create_squircle_icon(1024)
    master.save(BUILD_DIR / "icon-1024.png", format="PNG")

    electron_png = master.resize((512, 512), Image.Resampling.LANCZOS)
    electron_png.save(BUILD_DIR / "icon.png", format="PNG")

    master.save(
        BUILD_DIR / "icon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )

    # 2. Web / PWA icons
    master.save(
        PUBLIC_DIR / "favicon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48)],
    )
    master.resize((180, 180), Image.Resampling.LANCZOS).save(
        PUBLIC_DIR / "apple-touch-icon.png", format="PNG"
    )
    master.resize((192, 192), Image.Resampling.LANCZOS).save(
        PUBLIC_DIR / "icon-192.png", format="PNG"
    )
    master.resize((512, 512), Image.Resampling.LANCZOS).save(
        PUBLIC_DIR / "icon-512.png", format="PNG"
    )
    master.resize((128, 128), Image.Resampling.LANCZOS).save(
        PUBLIC_DIR / "app-icon.png", format="PNG"
    )

    # 3. Android mipmap icons
    densities = {
        "mdpi": (48, 108),
        "hdpi": (72, 162),
        "xhdpi": (96, 216),
        "xxhdpi": (144, 324),
        "xxxhdpi": (192, 432),
    }

    for density, (launcher_px, fg_px) in densities.items():
        out_dir = ANDROID_RES_DIR / f"mipmap-{density}"
        out_dir.mkdir(parents=True, exist_ok=True)

        create_square_android_icon(launcher_px, round_mask=False).save(
            out_dir / "ic_launcher.png", format="PNG"
        )
        create_square_android_icon(launcher_px, round_mask=True).save(
            out_dir / "ic_launcher_round.png", format="PNG"
        )

        # Adaptive icon foreground (safe-zone padded)
        fg_hi = fg_px * 2
        fg_img = draw_emblem(fg_hi, padding_ratio=0.18).resize(
            (fg_px, fg_px), Image.Resampling.LANCZOS
        )
        fg_img.save(out_dir / "ic_launcher_foreground.png", format="PNG")

    print("✅ Generated all Windows, Android, and Web/PWA icons successfully.")


if __name__ == "__main__":
    main()
