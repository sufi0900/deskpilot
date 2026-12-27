"""Generate DeskPilot multi-resolution Windows .ico and 512px PNG icon."""
from pathlib import Path
from PIL import Image, ImageDraw


def main():
    root = Path(__file__).resolve().parent.parent
    assets = root / 'assets'
    assets.mkdir(parents=True, exist_ok=True)

    img = Image.new('RGBA', (512, 512), (10, 13, 20, 255))
    d = ImageDraw.Draw(img)
    # Outer obsidian rounded badge with electric cyan border
    d.rounded_rectangle((16, 16, 496, 496), radius=116, fill=(10, 13, 20, 255), outline=(56, 189, 248, 220), width=14)
    # Inner desktop frame
    d.rounded_rectangle((86, 114, 426, 336), radius=34, fill=(17, 22, 34, 255), outline=(244, 246, 250, 255), width=18)
    # Stand
    d.line((192, 378, 320, 378), fill=(148, 160, 184, 255), width=18)
    # AI Pilot Compass / Spark in center
    d.polygon([(256, 152), (288, 225), (256, 298), (224, 225)], fill=(56, 189, 248, 255))
    d.polygon([(182, 225), (256, 195), (330, 225), (256, 255)], fill=(245, 158, 11, 255))
    d.ellipse((238, 207, 274, 243), fill=(10, 13, 20, 255))

    png_path = assets / 'deskpilot-512.png'
    ico_path = assets / 'deskpilot.ico'
    img.save(png_path)
    img.save(ico_path, format='ICO', sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print('Wrote', ico_path, 'and', png_path)


if __name__ == '__main__':
    main()
