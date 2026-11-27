#!/usr/bin/env python3
"""Synthetic, clearly fake ID-card fixtures for the TP scanner browser tests.

No real person's data. Requires: numpy, opencv-python(-headless), pillow, reportlab.
Usage: python3 tests/tp-scanner/make_fixtures.py <output dir>
Writes photos (JPEG), ground truth (truth.json) and GPKD samples (PDF + photo).
"""
import hashlib, json, math, os, sys
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageFont

OUT = sys.argv[1] if len(sys.argv) > 1 else 'fixtures'
os.makedirs(OUT, exist_ok=True)
RNG = np.random.default_rng(20261126)
PX = 20  # pixels per mm on the flat card
CW, CH = round(85.6 * PX), round(53.98 * PX)
QR_TEXT = '079099000001|111111111|NGUYEN VAN MAU THU|01021990|Nam|So 1 Pho Mau, Phuong Thu, Ha Noi|15032021'
FONT_DIRS = ['/usr/share/fonts/truetype/dejavu', '/usr/share/fonts/dejavu', '/usr/share/fonts/truetype']


def font(name, size):
    for d in FONT_DIRS:
        for root, _, files in os.walk(d):
            if name in files:
                return ImageFont.truetype(os.path.join(root, name), size)
    raise SystemExit('font not found: ' + name)


SANS, BOLD, MONO = 'DejaVuSans.ttf', 'DejaVuSans-Bold.ttf', 'DejaVuSansMono.ttf'


def background_texture(w, h, tint):
    y, x = np.mgrid[0:h, 0:w]
    base = np.zeros((h, w, 3), np.float32)
    for c in range(3):
        base[..., c] = tint[c] + 10 * np.sin(x / 37.0 + c) * np.cos(y / 53.0)
    for k in range(18):  # guilloche-like curves
        phase = k * 0.35
        xs = np.arange(w)
        yy = (h / 2 + (h / 3) * np.sin(xs / (60 + k * 3) + phase)).astype(int)
        for dy in (0, 1):
            ok = (yy + dy >= 0) & (yy + dy < h)
            base[(yy + dy)[ok], xs[ok]] -= 18
    return np.clip(base, 0, 255).astype(np.uint8)


def draw_text(draw, xy, text, size, bold=False, mono=False, fill=(25, 25, 30)):
    f = font(MONO if mono else (BOLD if bold else SANS), size)
    draw.text(xy, text, font=f, fill=fill)
    return draw.textbbox(xy, text, font=f)


def date_box(draw, xy, label, value, size):
    """Draw 'label value' and return the bounding box of the dd/mm/yyyy value only."""
    f = font(SANS, size)
    draw.text(xy, label, font=f, fill=(25, 25, 30))
    lx = draw.textbbox(xy, label + ' ', font=f)[2]
    return draw_text(draw, (lx, xy[1]), value, size, bold=True)


def make_front():
    img = Image.fromarray(background_texture(CW, CH, (226, 236, 232)))
    d = ImageDraw.Draw(img)
    s = round(2.3 * PX)
    draw_text(d, (round(0.30 * CW), round(0.035 * CH)), 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', round(1.9 * PX), bold=True)
    draw_text(d, (round(0.36 * CW), round(0.10 * CH)), 'Độc lập - Tự do - Hạnh phúc', round(1.8 * PX))
    draw_text(d, (round(0.36 * CW), round(0.18 * CH)), 'MẪU THỬ - DỮ LIỆU GIẢ', round(2.6 * PX), bold=True, fill=(170, 20, 20))
    num = draw_text(d, (round(0.30 * CW), round(0.27 * CH)), 'Số / No.: 079099000001', s, bold=True)
    draw_text(d, (round(0.30 * CW), round(0.36 * CH)), 'Họ và tên / Full name:', s)
    name = draw_text(d, (round(0.30 * CW), round(0.42 * CH)), 'NGUYỄN VĂN MẪU THỬ', round(2.7 * PX), bold=True)
    dob = date_box(d, (round(0.30 * CW), round(0.51 * CH)), 'Ngày sinh / Date of birth:', '01/02/1990', s)
    draw_text(d, (round(0.30 * CW), round(0.585 * CH)), 'Giới tính / Sex: Nam   Quốc tịch / Nationality: Việt Nam', s)
    draw_text(d, (round(0.30 * CW), round(0.66 * CH)), 'Quê quán / Place of origin: Xã Mẫu, Huyện Thử', s)
    draw_text(d, (round(0.30 * CW), round(0.74 * CH)), 'Nơi thường trú / Place of residence:', s)
    draw_text(d, (round(0.30 * CW), round(0.81 * CH)), 'Số 1 Phố Mẫu, Phường Thử, Hà Nội', s)
    exp = date_box(d, (round(0.03 * CW), round(0.90 * CH)), 'Có giá trị đến:', '01/02/2030', round(2.1 * PX))
    # Portrait placeholder (simple shapes, not a person).
    px0, py0, px1, py1 = round(0.035 * CW), round(0.36 * CH), round(0.255 * CW), round(0.85 * CH)
    d.rectangle([px0, py0, px1, py1], fill=(200, 210, 225))
    d.ellipse([px0 + 70, py0 + 60, px1 - 70, py0 + 300], fill=(150, 160, 175))
    d.ellipse([px0 + 30, py0 + 300, px1 - 30, py1 + 120], fill=(120, 130, 150))
    d.rectangle([px0, py1, px1, py1 + 4], fill=(226, 236, 232))
    # QR at the top-right, as on the chip ID card.
    enc = cv2.QRCodeEncoder.create()
    qr = enc.encode(QR_TEXT)
    q = round(0.215 * CW)
    qr = cv2.resize(qr, (q, q), interpolation=cv2.INTER_NEAREST)
    qx, qy = round(0.765 * CW), round(0.05 * CH)
    img.paste(Image.fromarray(qr).convert('RGB'), (qx, qy))
    boxes = {'dob': dob, 'expiry': exp}
    other = {'number': num, 'name': name}
    return img, boxes, other, [qx, qy, q, q]


def make_back():
    img = Image.fromarray(background_texture(CW, CH, (232, 230, 236)))
    d = ImageDraw.Draw(img)
    s = round(1.9 * PX)
    draw_text(d, (round(0.04 * CW), round(0.06 * CH)), 'Đặc điểm nhân dạng / Personal identification:', s)
    draw_text(d, (round(0.04 * CW), round(0.13 * CH)), 'Nốt ruồi C:1cm trên trước mép trái (mẫu)', s)
    issue = date_box(d, (round(0.04 * CW), round(0.24 * CH)), 'Ngày, tháng, năm / Date, month, year:', '15/03/2021', s)
    draw_text(d, (round(0.06 * CW), round(0.33 * CH)), 'CỤC TRƯỞNG CỤC CẢNH SÁT (MẪU THỬ)', round(2.0 * PX), bold=True)
    pts = [(round(0.12 * CW) + i * 9, round(0.47 * CH) + int(25 * math.sin(i / 3.0))) for i in range(40)]
    d.line(pts, fill=(20, 30, 120), width=5)  # signature-like scribble
    draw_text(d, (round(0.12 * CW), round(0.55 * CH)), 'Nguyễn Văn Ký Mẫu', s, bold=True)
    for k, x0 in enumerate((round(0.665 * CW), round(0.835 * CW))):  # fingerprint-like rings
        cx, cy = x0 + 115, round(0.30 * CH)
        for r in range(8, 115, 8):
            d.ellipse([cx - r, cy - int(r * 1.3), cx + r, cy + int(r * 1.3)], outline=(60, 60, 70), width=3)
        draw_text(d, (x0 + 20, round(0.58 * CH)), 'Ngón trỏ ' + ('trái' if k == 0 else 'phải'), round(1.7 * PX))
    mrz = ['IDVNM0990000014079099000001<<8', '9002014M3002013VNM<<<<<<<<<<<6', 'NGUYEN<<VAN<MAU<THU<<<<<<<<<<<']
    for i, line in enumerate(mrz):
        draw_text(d, (round(0.035 * CW), round((0.70 + i * 0.095) * CH)), line, round(3.05 * PX), mono=True)
    return img, {'issue': issue}, {}, None


def rounded_alpha(w, h, r):
    m = Image.new('L', (w, h), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, w - 1, h - 1], radius=r, fill=255)
    return np.array(m)


def cluttered(w, h):
    bg = np.zeros((h, w, 3), np.uint8)
    bg[:] = RNG.integers(60, 120, 3)
    noise = RNG.normal(0, 18, (h // 8 + 1, w // 8 + 1, 3))
    bg = np.clip(bg + cv2.resize(noise, (w, h)), 0, 255).astype(np.uint8)
    for _ in range(40):
        c = tuple(int(v) for v in RNG.integers(0, 255, 3))
        p1 = tuple(int(v) for v in (RNG.integers(0, w), RNG.integers(0, h)))
        p2 = tuple(int(v) for v in (RNG.integers(0, w), RNG.integers(0, h)))
        if RNG.random() < .5:
            cv2.line(bg, p1, p2, c, int(RNG.integers(2, 12)))
        else:
            cv2.circle(bg, p1, int(RNG.integers(10, 120)), c, -1)
    cv2.putText(bg, 'BAN PHIM / MAU', (40, h - 60), cv2.FONT_HERSHEY_SIMPLEX, 2, (200, 200, 200), 4)
    return bg


def photograph(card, dst_quad, size, light=0.0, blur=0.0, noise=4.0):
    """Project the flat card into a cluttered photo. dst_quad = TL,TR,BR,BL of the card."""
    w, h = size
    src = np.float32([[0, 0], [CW, 0], [CW, CH], [0, CH]])
    m = cv2.getPerspectiveTransform(src, np.float32(dst_quad))
    rgb = np.array(card.convert('RGB'))
    warped = cv2.warpPerspective(rgb, m, (w, h), flags=cv2.INTER_LINEAR)
    alpha = cv2.warpPerspective(rounded_alpha(CW, CH, round(3.2 * PX)), m, (w, h), flags=cv2.INTER_LINEAR)
    a = (alpha.astype(np.float32) / 255)[..., None]
    photo = cluttered(w, h).astype(np.float32) * (1 - a) + warped.astype(np.float32) * a
    if light:
        y, x = np.mgrid[0:h, 0:w]
        photo *= (1 - light + light * 1.6 * (x / w))[..., None]
    if blur:
        photo = cv2.GaussianBlur(photo, (0, 0), blur)
    photo += RNG.normal(0, noise, photo.shape)
    return np.clip(photo, 0, 255).astype(np.uint8)


def quad(cx, cy, scale, angle_deg, keystone=0.0, skew=0.0):
    """Card corners TL,TR,BR,BL rotated by angle (clockwise in image), with perspective-like distortion."""
    hw, hh = CW * scale / 2, CH * scale / 2
    pts = np.array([[-hw * (1 - keystone), -hh], [hw * (1 - keystone), -hh + skew], [hw, hh], [-hw, hh]], np.float64)
    t = math.radians(angle_deg)
    rot = np.array([[math.cos(t), -math.sin(t)], [math.sin(t), math.cos(t)]])
    return (pts @ rot.T + [cx, cy]).tolist()


CASES = [
    # name, side, photo size, quad args, extra
    ('front_flat', 'front', (1600, 1200), (800, 600, 0.75, 4), {}),
    ('front_rot90', 'front', (1200, 1600), (600, 800, 0.72, 90), {}),
    ('front_rot180_tilt', 'front', (1600, 1200), (820, 590, 0.7, 186, 0.08), {}),
    ('front_rot270', 'front', (1200, 1600), (600, 820, 0.7, 272, 0.05), {}),
    ('front_oblique', 'front', (1600, 1200), (790, 620, 0.68, -18, 0.16, 40), {'light': 0.35}),
    ('front_far_blur', 'front', (2000, 1500), (1000, 760, 0.62, 8, 0.04), {'blur': 1.1, 'noise': 6}),
    ('back_flat', 'back', (1600, 1200), (800, 600, 0.75, -3), {}),
    ('back_rot180', 'back', (1600, 1200), (800, 600, 0.72, 177, 0.06), {'light': 0.25}),
    ('back_rot90_tilt', 'back', (1200, 1600), (600, 800, 0.7, 98, 0.1, 30), {}),
]


def main():
    front, fdates, fother, qr_box = make_front()
    back, bdates, _, _ = make_back()
    front.save(os.path.join(OUT, 'card_front_flat.png'))
    back.save(os.path.join(OUT, 'card_back_flat.png'))
    truth = {
        'card': [CW, CH],
        'qrHash': hashlib.sha256(QR_TEXT.encode()).hexdigest()[:24],
        'front': {'dates': fdates, 'other': fother, 'qr': qr_box},
        'back': {'dates': bdates, 'other': {}, 'qr': None},
        'photos': {},
    }
    for name, side, size, qargs, extra in CASES:
        q = quad(*qargs)
        photo = photograph(front if side == 'front' else back, q, size, **extra)
        cv2.imwrite(os.path.join(OUT, name + '.jpg'), cv2.cvtColor(photo, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 90])
        truth['photos'][name] = {'side': side, 'corners': q, 'size': list(size)}
    # GPKD: a 3-page text PDF with an embedded Unicode font, plus a photographed A4 page.
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen import canvas as rl
    for d in FONT_DIRS:
        for root, _, files in os.walk(d):
            if SANS in files:
                pdfmetrics.registerFont(TTFont('DejaVu', os.path.join(root, SANS)))
                break
    c = rl.Canvas(os.path.join(OUT, 'gpkd_3pages.pdf'), pagesize=A4)
    for page in range(1, 4):
        c.setFont('DejaVu', 18)
        c.drawString(72, 770, 'GIẤY CHỨNG NHẬN ĐĂNG KÝ HỘ KINH DOANH (MẪU THỬ)')
        c.setFont('DejaVu', 12)
        for i in range(30):
            c.drawString(72, 730 - i * 20, f'Trang {page} - dòng {i + 1}: nội dung giả lập để kiểm thử, không phải giấy tờ thật.')
        c.rect(40, 40, A4[0] - 80, A4[1] - 80)
        c.showPage()
    c.save()
    doc = Image.new('RGB', (1240, 1754), (250, 250, 247))
    dd = ImageDraw.Draw(doc)
    draw_text(dd, (120, 120), 'GIẤY PHÉP KINH DOANH - MẪU THỬ', 44, bold=True)
    for i in range(40):
        draw_text(dd, (120, 220 + i * 36), f'Dòng {i + 1}: dữ liệu giả lập dùng cho kiểm thử căn chỉnh giấy tờ.', 26)
    dd.rectangle([60, 60, 1180, 1694], outline=(30, 30, 30), width=4)
    src = np.float32([[0, 0], [1240, 0], [1240, 1754], [0, 1754]])
    dq = [[360, 140], [1260, 210], [1330, 1450], [300, 1400]]
    m = cv2.getPerspectiveTransform(src, np.float32(dq))
    w, h = 1600, 1600
    warped = cv2.warpPerspective(np.array(doc), m, (w, h))
    mask = cv2.warpPerspective(np.full((1754, 1240), 255, np.uint8), m, (w, h))[..., None] / 255.0
    photo = cluttered(w, h) * (1 - mask) + warped * mask
    cv2.imwrite(os.path.join(OUT, 'gpkd_photo.jpg'), cv2.cvtColor(np.clip(photo, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 90])
    truth['gpkdPhoto'] = {'corners': dq, 'size': [w, h], 'page': [1240, 1754]}
    # A fake comparison signature photographed on greyish paper (margins to trim).
    sig = Image.new('RGB', (1500, 900), (214, 212, 205))
    sd = ImageDraw.Draw(sig)
    ink = (22, 40, 150)
    sd.text((330, 230), 'Đã đối chiếu bản gốc', font=font(SANS, 58), fill=ink)
    pts = [(560 + i * 9, 430 + int(45 * math.sin(i / 3.0))) for i in range(45)]
    sd.line(pts, fill=ink, width=7)
    sd.line([(500, 520), (1000, 505)], fill=ink, width=6)
    sd.text((470, 560), 'Người Thử Mẫu', font=font(SANS, 54), fill=ink)
    sig.save(os.path.join(OUT, 'signature.jpg'), quality=92)
    truth['signature'] = {'ink': [330, 230, 1010, 630]}
    with open(os.path.join(OUT, 'truth.json'), 'w', encoding='utf8') as f:
        json.dump(truth, f, ensure_ascii=False, indent=1)
    print('fixtures:', OUT, len(CASES), 'photos')


if __name__ == '__main__':
    main()
