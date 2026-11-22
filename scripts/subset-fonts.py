from fontTools import subset
from pathlib import Path
import brotli, hashlib, os, tempfile

fonts_out = Path('public/fonts')
sources_dir = Path('assets/font-sources')
hash_file = fonts_out / '.subset-hash'

if not sources_dir.exists():
    print('No assets/font-sources directory; skipping font subsetting.', flush=True)
    raise SystemExit(0)

sources = sorted(sources_dir.iterdir())
expected_outputs = [fonts_out / (p.stem + '.woff2') for p in sources]

if os.environ.get('SKIP_FONT_SUBSET') == '1' and all(o.exists() for o in expected_outputs):
    print('Skipped font subsetting (SKIP_FONT_SUBSET=1, existing woff2 reused).', flush=True)
    raise SystemExit(0)

text = ''.join(
    p.read_text(encoding='utf-8')
    for p in sorted(Path('src').rglob('*'))
    if p.suffix in ['.astro', '.ts', '.tsx', '.md', '.mdx', '.json']
)
chars = set(map(ord, text)) | set(range(32, 591)) | set(range(0x2000, 0x2070)) | set(range(0x3000, 0x3040))

digest = hashlib.sha256()
digest.update(','.join(map(str, sorted(chars))).encode('ascii'))
for p in sources:
    st = p.stat()
    digest.update(f'|{p.name}:{st.st_size}:{st.st_mtime_ns}'.encode('utf-8'))
fingerprint = digest.hexdigest()

if hash_file.exists() and hash_file.read_text(encoding='utf-8').strip() == fingerprint and all(o.exists() for o in expected_outputs):
    print('Fonts up to date (hash matched); skipping subsetting.', flush=True)
    raise SystemExit(0)

original = brotli.compress
brotli.compress = lambda data, **kw: original(data, **{**kw, 'quality': 5})
fonts_out.mkdir(parents=True, exist_ok=True)

for p in sources:
    options = subset.Options()
    options.flavor = 'woff2'
    options.name_IDs = ['*']
    options.name_legacy = True
    options.name_languages = ['*']
    options.recalc_timestamp = False
    font = subset.load_font(str(p), options)
    sub = subset.Subsetter(options=options)
    sub.populate(unicodes=chars)
    sub.subset(font)
    out = fonts_out / (p.stem + '.woff2')
    with tempfile.NamedTemporaryFile(dir=out.parent, suffix='.tmp', delete=False) as temp:
        temp_path = temp.name
    try:
        subset.save_font(font, temp_path, options)
        if out.exists() and out.read_bytes() == Path(temp_path).read_bytes():
            os.unlink(temp_path)
        else:
            os.replace(temp_path, out)
    finally:
        if Path(temp_path).exists():
            os.unlink(temp_path)
    print(out.name, out.stat().st_size, flush=True)

hash_file.write_text(fingerprint, encoding='utf-8')
