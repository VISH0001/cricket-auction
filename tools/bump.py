# Stamp a new version on every script/template URL and the version label, so browsers fetch the new files.
import re, sys, datetime, pathlib
root = pathlib.Path('/home/claude/cricket-auction')
now = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None) + datetime.timedelta(hours=5, minutes=30)
v = sys.argv[1] if len(sys.argv) > 1 else now.strftime('%Y%m%d%H%M')
label = now.strftime('%-d %b, %-I:%M %p').replace('AM','am').replace('PM','pm')
for f in ['index.html','app.html','captain.html','sheet.html','auctioneer.html','guide.html','privacy.html','app.js','captain.js','sheet.js','auctioneer.js','cloud-auth.js','cloud-db.js','admin.js','export.js']:
    p = root / f; s = p.read_text()
    s = re.sub(r'(\.(?:js|xlsx))\?v=[0-9]+', r'\1?v=' + v, s)
    s = re.sub(r"const APP_VERSION = '[^']*';", f"const APP_VERSION = '{label}';", s)
    p.write_text(s)
(root / 'version.json').write_text('{"v":"%s"}\n' % v)
print(v, label)
