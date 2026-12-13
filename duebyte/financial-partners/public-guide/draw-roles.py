from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import simpleSplit
import pypdfium2 as pdfium
from pypdf import PdfReader

root=Path(__file__).resolve().parent
dest=root/'downloads'
dest.mkdir(exist_ok=True)
pdf=dest/'duebyte-network-roles.pdf'
W,H=1080,785
c=Canvas(str(pdf),pagesize=(W,H))
c.setTitle('DueByte | Network roles and settlement routes')
c.setAuthor('DueByte')
ink='#142b36'; muted='#405964'; accent='#08665c'
def line(x,y,s,size=12,bold=False,col=ink):
    c.setFillColor(HexColor(col)); c.setFont('Helvetica-Bold' if bold else 'Helvetica',size)
    c.drawString(x,H-y,s)
def rule(x,y,x2,y2,color):
    c.setStrokeColor(HexColor(color));c.line(x,H-y,x2,H-y2)
def arrow(x,y,w):
    c.setLineWidth(1.5);rule(x,y,x+w,y,'#608087');rule(x+w-5,y-4,x+w,y,'#608087');rule(x+w-5,y+4,x+w,y,'#608087')
def card(x,y,title,body):
    width=310
    c.setFillColor(HexColor('#f3f7f6'));c.roundRect(x,H-y-73,width,73,6,fill=1,stroke=0)
    line(x+13,y+20,title,13,True)
    lines=simpleSplit(body,'Helvetica',11.3,width-26)
    assert len(lines)<=3,(title,lines)
    for i,s in enumerate(lines):
        c.saveState()
        txt=c.beginText(x+13,H-y-38-14*i);txt.setFillColor(HexColor(muted));txt.setFont('Helvetica',11.3);txt.setWordSpace(0)
        spaces=s.count(' ')
        if i<len(lines)-1 and spaces:txt.setWordSpace((width-26-c.stringWidth(s,'Helvetica',11.3))/spaces)
        txt.textOut(s);c.drawText(txt);c.restoreState()
def lane(y,title,cards):
    line(36,y,title,13,True,accent)
    for i,(name,body) in enumerate(cards):
        x=36+i*349;card(x,y+10,name,body)
        if i<2:arrow(x+314,y+47,31)
line(36,36,'DueByte',17,True,accent);line(847,36,'For Kraken institutional review',13,False,muted)
line(36,78,'Network roles and settlement routes',31,True)
line(36,103,'Policy adopted at block 276503. Initial Fund sale and future-series issuance limits are zero. Financial appointments are pending.',13)
lane(141,'Who appoints and enforces',[
 ('Network voters','Appoint legal parties and Council signers. Set markets, limits, quorum, effective height and replacement terms.'),
 ('Delegated Network Council','Sign emergency instructions within the voted mandate. A fresh decision and recovery evidence are required to resume.'),
 ('Relays and validators','The technical company or another relay submits the signed instruction. Validators verify and enforce the committed outcome.')])
lane(252,'Protected DUBYT purchase',[
 ('Buyer and appointed seller','Bind a funded order to the buyer wallet. The Fund administrator releases only eligible inventory for verified independent demand.'),
 ('Issuer and safeguarding institution','Match delivery and final segregated USD. Convert USDC or USDT before issuance under the voted policy. The issuer authorises the issue.'),
 ('Buyer lot and working nodes','The network locks 95% in the buyer lot. It allocates the balance via the Fund to eligible working nodes by collateral.')])
lane(363,'Exercise and direct redemption',[
 ('Buyer and protection obligor','The buyer selects a lot. Under its terms, DUBYT returns to restricted inventory and existing USDB is released to the buyer.'),
 ('Lawful USDB holder and issuer','A holder can request USD at par directly. The issuer owns the obligation. The system locks the units pending final payout.'),
 ('Payout provider and validators','Pay USD to the holder. Reconcile the bank payment and reserve. Retire the locked USDB once after confirmed payout.')])
lane(474,'Business settlement order',[
 ('Business customer','Submit a verified order, purpose, amount, series and destination to the appointed issuer.'),
 ('Issuer and safeguarding institution','Match final available USD to the order and check unused limits. A preorder alone creates no issuance capacity.'),
 ('Customer wallet','Receive the funded USDB at par. This route creates no personal DUBYT lot and carries no working-node allocation.')])
line(36,607,'Where an exchange participates',15,True)
for i,s in enumerate([
 'A venue can review native integration, support ordinary spot trading and propose qualified partners. Secondary trades create no protected lot.',
 'For a protected fill, the venue or appointed seller must supply the attribution and settlement evidence. Venue cancellation and in-flight fills must reconcile.',
 'Kraken is a prospective reviewer. Seller, issuer, reserve, protection, payout and liquidity responsibilities require named entities and signed mandates.']):
    line(36,630+i*20,s,12,col=muted)
rule(36,693,1044,693,'#b6c7c8')
line(36,719,'Technology operator',12,True);line(172,719,'Leges Universum LLC provides software, evidence relay and read-only reporting. Financial keys stay with the appointed parties.',12)
line(36,745,'Review materials',12,True);line(172,745,'duebyte.com/documentation.html#fund-rules',12,False,accent)
c.linkURL('https://duebyte.com/documentation.html#fund-rules',(170,H-750,485,H-730),relative=0)
c.showPage();c.save()
doc=pdfium.PdfDocument(str(pdf))
im=doc[0].render(scale=1.6).to_pil();im.save(dest/'duebyte-network-roles.png')
im.thumbnail((1080,785));im.save(root/'review.png')
text=PdfReader(pdf).pages[0].extract_text()
assert all(s in text for s in ['276503','95%','protection obligor','Payout provider','Kraken'])
