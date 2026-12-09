#!/usr/bin/env python3
"""Build the versioned MuscleTalk TF-card asset tree (fonts, icons, voices, manifest) and sync it incrementally.

  python scripts/build-tf-assets.py --out E:/MuscleTalk-Kokoro/output/tf-staging [--sync L:/] [--skip-icons]

Tree (FAT paths are case-insensitive; firmware uses /aac/...):
  AAC/manifest.json
  AAC/fonts/inter-bold-{18,24,32}.vlw      Inter Bold subset (Latin / punctuation)       -> M5GFX VLW, 8-bit antialiased
  AAC/fonts/notosc-bold-{18,24,32}.vlw     Noto Sans SC Bold subset (all vocabulary + UI glyphs)
  AAC/icons/{24,32,48}/<name>.a8           raw 8-bit alpha masks rasterised from the approved v0.5.4 LineIcon SVGs
  AAC/voices/<voice>/<locale>/<id>.wav     16 kHz PCM16 mono Kokoro clips (copied from the Kokoro output, never deleted)
Sync is additive: existing files on the card are never deleted; a file is only copied when missing or of different size.
Fonts: Inter (SIL OFL 1.1) and Noto Sans SC (SIL OFL 1.1), taken from locally installed copies. Requires Pillow."""
import argparse, hashlib, json, pathlib, re, shutil, struct, subprocess, sys, tempfile, time
from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
INTER = pathlib.Path.home() / 'AppData/Local/Microsoft/Windows/Fonts/Inter_18pt-Bold.ttf'
NOTO = pathlib.Path(r'C:/Windows/Fonts/NotoSansSC-VF.ttf')
SIZES = (18, 24, 32)
ICON_SIZES = (24, 32, 48)
ORDER = ["speech","cup","medical","wave","compass","clock","undo","question","ear","check","stop","rest","hand","chair","sensor","heart","note","plate","door","sun","glasses","pill","alert","bell","music","star","back","home","more","prev","spark","settings"]
KOKORO_VOICES = pathlib.Path(r'E:/MuscleTalk-Kokoro/output/cores3-microsd-16k/aac/voices')
KOKORO_PREVIEWS = pathlib.Path(r'E:/MuscleTalk-Kokoro/output/audition-cores3-16k/aac/voices')
EXTRA = '—–‘’“”…·•×°±½¼¾→←↑↓✓›‹«»©®™€£¥%/&@#*+=<>[]{}()|~^_`\\"\'!?,.:;-'


def collect_codepoints():
    cps = set(range(0x20, 0x7F)) | {ord(c) for c in EXTRA}
    files = [*(ROOT / 'shared').glob('*.json'), *(ROOT / 'shared/locales').glob('*.json'), *(ROOT / 'firmware/cores3/src').glob('*.cpp'),
             ROOT / 'firmware/cores3/include/shared_aac_data.h']
    for f in files:
        for ch in f.read_text(encoding='utf-8', errors='ignore'):
            if ord(ch) >= 0x80 and ord(ch) <= 0xFFFF and (ch.isprintable() and not ch.isspace()):
                cps.add(ord(ch))
    return sorted(cps)


def build_vlw(font: ImageFont.FreeTypeFont, cps, px):
    ascent, descent = font.getmetrics()
    glyphs = []
    for cp in cps:
        ch = chr(cp)
        if cp > 0x20 and font.getmask(ch).getbbox() is None:
            continue  # font lacks this glyph (renders empty): leave it out so the firmware can fall back
        l, t, r, b = font.getbbox(ch, anchor='ls')
        w, h = max(0, r - l), max(0, b - t)
        adv = int(round(font.getlength(ch)))
        if w > 255 or adv > 255 or adv < 0:
            continue
        im = Image.new('L', (max(w, 1), max(h, 1)), 0)
        if w and h:
            ImageDraw.Draw(im).text((-l, -t), ch, font=font, fill=255, anchor='ls')
        glyphs.append((cp, h, w, adv, -t, l, im.tobytes() if (w and h) else b''))
    head = struct.pack('>6i', len(glyphs), 11, px, 0, ascent, descent)
    table = b''.join(struct.pack('>7i', cp, h, w, adv, dy, dx, 0) for cp, h, w, adv, dy, dx, _ in glyphs)
    return head + table + b''.join(g[6] for g in glyphs), len(glyphs)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build_fonts(out):
    d = out / 'AAC/fonts'; d.mkdir(parents=True, exist_ok=True)
    cps = collect_codepoints()
    latin = [c for c in cps if c < 0x2500 or 0xFF00 > c >= 0x2000 and c < 0x2200]
    entries = []
    for px in SIZES:
        inter = ImageFont.truetype(str(INTER), px)
        noto = ImageFont.truetype(str(NOTO), px); noto.set_variation_by_axes([700])
        for name, font, subset in (('inter-bold', inter, [c for c in cps if c < 0x3000]), ('notosc-bold', noto, cps)):
            data, n = build_vlw(font, subset, px)
            p = d / f'{name}-{px}.vlw'; p.write_bytes(data)
            entries.append({'file': f'fonts/{p.name}', 'family': 'Inter' if name.startswith('inter') else 'Noto Sans SC', 'weight': 'Bold', 'px': px,
                            'glyphs': n, 'bytes': len(data), 'sha256': sha(p), 'license': 'OFL-1.1'})
    return entries


def build_icons(out):
    src = (ROOT / 'web/src/illustrations/LineIcon.tsx').read_text(encoding='utf-8')
    edge = r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
    CELL = 288
    cases = {m.group(1): m.group(2) for m in re.finditer(r"case '(\w+)':\s*return \(\s*<>(.*?)</>", src, re.S)}
    def svg(body):
        body = re.sub(r"=\{stroke\}", '="#000"', body.replace('fill={stroke}', 'fill="#000"'))
        return f'<svg xmlns="http://www.w3.org/2000/svg" width="{CELL}" height="{CELL}" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2.05" stroke-linecap="round" stroke-linejoin="round">{body}</svg>'
    cells = ''.join(f'<div style="width:{CELL}px;height:{CELL}px;float:left;background:#fff">{svg(cases[n])}</div>' for n in ORDER)
    tmp = pathlib.Path(tempfile.mkdtemp()); html = tmp / 'i.html'; png = tmp / 'i.png'
    html.write_text(f'<html><body style="margin:0;width:{CELL*8}px">{cells}</body></html>')
    subprocess.run([edge, '--headless', '--disable-gpu', '--hide-scrollbars', f'--window-size={CELL*8},{CELL*4+120}', f'--screenshot={png}', html.as_uri()], check=True, capture_output=True)
    im = Image.open(png).convert('L')
    for s in ICON_SIZES:
        d = out / f'AAC/icons/{s}'; d.mkdir(parents=True, exist_ok=True)
        for i, name in enumerate(ORDER):
            c = im.crop(((i % 8) * CELL, (i // 8) * CELL, (i % 8 + 1) * CELL, (i // 8 + 1) * CELL)).resize((s, s), Image.LANCZOS)
            (d / f'{name}.a8').write_bytes(bytes(255 - v for v in c.getdata()))
    return {'sizes': list(ICON_SIZES), 'count': len(ORDER), 'names': ORDER}


def sync_voices(dst_root):
    """Additive copy of completed Kokoro clips into <dst_root>/AAC/voices. Returns (copied, skipped)."""
    copied = skipped = 0
    for base in (KOKORO_VOICES, KOKORO_PREVIEWS):
        if not base.exists():
            continue
        for f in base.rglob('*.wav'):
            if f.stat().st_size <= 44:
                continue
            dst = dst_root / 'AAC/voices' / f.relative_to(base)
            if dst.exists() and dst.stat().st_size == f.stat().st_size:
                skipped += 1; continue
            dst.parent.mkdir(parents=True, exist_ok=True); shutil.copy2(f, dst); copied += 1
    return copied, skipped


def count_voices(root):
    out = {}
    for v in sorted((root / 'AAC/voices').glob('*')):
        out[v.name] = {l.name: len([f for f in l.glob('*.wav') if f.name != 'preview.wav']) for l in sorted(v.glob('*')) if l.is_dir() and l.name in ('en', 'zh-Hans')}
    return out


def write_manifest(root, fonts, icons):
    voices = count_voices(root)
    total = sum(n for v in voices.values() for n in v.values())
    m = {'schema': 1, 'assetVersion': '0.5.5', 'generated': time.strftime('%Y-%m-%dT%H:%M:%S'), 'fontCount': len(fonts), 'iconCount': icons['count'],
         'voiceClips': total, 'voiceExpectedTotal': 2272, 'fonts': fonts, 'icons': icons, 'voices': voices,
         'notes': 'Additive sync; built-in firmware fonts, icons and LittleFS emergency clips remain the fallback.'}
    (root / 'AAC/manifest.json').write_text(json.dumps(m, ensure_ascii=False, indent=1), encoding='utf-8')
    return m


def sync_tree(src, dst):
    """Additive copy of fonts/icons/manifest (never deletes)."""
    for f in (src / 'AAC').rglob('*'):
        if f.is_file() and 'voices' not in f.relative_to(src / 'AAC').parts:
            d = dst / f.relative_to(src)
            if not d.exists() or d.stat().st_size != f.stat().st_size or f.name == 'manifest.json' or sha(d) != sha(f):
                d.parent.mkdir(parents=True, exist_ok=True); shutil.copy2(f, d)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=r'E:/MuscleTalk-Kokoro/output/tf-staging')
    ap.add_argument('--sync', default=None, help='TF card root, e.g. L:/ (additive; only AAC/ is touched)')
    ap.add_argument('--skip-icons', action='store_true')
    ap.add_argument('--skip-fonts', action='store_true')
    a = ap.parse_args()
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
    old = {}
    mp = out / 'AAC/manifest.json'
    if mp.exists():
        old = json.loads(mp.read_text(encoding='utf-8'))
    fonts = old.get('fonts', []) if a.skip_fonts else build_fonts(out)
    icons = old.get('icons', {}) if a.skip_icons else build_icons(out)
    if a.sync:
        dst = pathlib.Path(a.sync)
        copied, skipped = sync_voices(dst)
        write_manifest(out, fonts, icons)  # staging manifest (voices counted below from the card)
        sync_tree(out, dst)
        m = write_manifest(dst, fonts, icons)  # manifest on the card reflects what is actually on the card
        print(f'voices copied={copied} skipped(existing)={skipped}; card clips={m["voiceClips"]}/2272')
    else:
        m = write_manifest(out, fonts, icons)
    print('fonts', [(f['file'], f['glyphs'], f['bytes']) for f in fonts])
    print('icons', icons.get('count'), 'manifest ok')
