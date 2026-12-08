"""Print a private bank-pilot redemption application from stdin to stdout."""
import io
import json
import sys
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer

data = json.loads(sys.stdin.buffer.read())
font_dir = Path(__file__).resolve().parents[2] / "desktop/coin/desktop-wallet/fonts"
pdfmetrics.registerFont(TTFont("BankCopy", str(font_dir / "IBMPlexMono-Regular.ttf")))
buf = io.BytesIO()
doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=47, rightMargin=47,
                        topMargin=42, bottomMargin=42, title="USDB redemption application")
parts = []

def line(value, size=10, space=6, color="#192632", font="BankCopy", link=None):
    style = ParagraphStyle("field", fontName=font, fontSize=size, leading=size*1.4,
                           spaceAfter=space, textColor=colors.HexColor(color), splitLongWords=True)
    content = escape(str(value))
    if link:
        content = "<a href=" + quoteattr(link) + ' color="#164a75"><u>' + content + "</u></a>"
    parts.append(Paragraph(content, style))

def field(label, value):
    line(label, 8, 0, "#536370", "Helvetica-Bold")
    line(value)

line("DueByte  /  Bank pilot", 11, 12, font="Helvetica-Bold")
line("USDB redemption application", 23, 6, font="Helvetica-Bold")
line("Signed copy · Simulated funds", 10, 14)
field("APPLICATION REFERENCE", data["ref"])
amount = f'{data["cents"] // 100:,}.{data["cents"] % 100:02d}'
field("REDEMPTION AND USD PAYOUT", f"{amount} USDB  /  {amount} USD")
field("ISSUING BANK", data["issuer"])
field("SIGNING WALLET", data["wallet"])
a = data["account"]
field("ACCOUNT HOLDER", a["holder"])
field("RECEIVING BANK", a["bank"])
if a["rail"] == "US_ACH":
    field("US ACH · ROUTING NUMBER", a["routing"])
    field("USD ACCOUNT NUMBER", a["number"])
else:
    field("IBAN", a["iban"])
    field("SWIFT / BIC", a["bic"])
field("PAYOUT STATUS", data["status"])
line("Acceptance of the bank’s public offer", 14, 4, font="Helvetica-Bold")
line(data["consent"])
line("Public offer · Version " + data["offer"]["version"], link=data["url"])
field("SIGNED IN UTC", data["acceptedAt"] + "  /  " + data["algorithm"])
parts.append(PageBreak())
line("Accepted public offer", 21, 12, font="Helvetica-Bold")
for paragraph in data["offerText"].splitlines():
    line(paragraph, 11)
parts.append(Spacer(1, 12))
line(data["url"], link=data["url"])
field("OFFER SHA-256", data["offer"]["sha256"])
field("SIGNED ACCEPTANCE SHA-256", data["proofDigest"])
field("APPLICATION REFERENCE", data["ref"])
doc.build(parts)
sys.stdout.buffer.write(buf.getvalue())
