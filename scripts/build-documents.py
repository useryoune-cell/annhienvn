"""Build the two Vietnamese PDF deliverables from the verified app and live QA.

Run after scripts/live-test.mjs. Uses embedded TrueType fonts and vector diagrams.
"""
from pathlib import Path
from xml.sax.saxutils import escape
import json, math
from datetime import datetime, timezone, timedelta
from reportlab.pdfgen import canvas
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, Image, KeepTogether
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_LEFT, TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.graphics.shapes import Drawing, Rect, Line, Polygon, String
from PIL import Image as PILImage

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output'/'pdf';OUT.mkdir(parents=True,exist_ok=True)
QA=ROOT/'artifacts'/'live';TMP=ROOT/'artifacts'/'documents';TMP.mkdir(parents=True,exist_ok=True)
LIVE=json.loads((QA/'report.json').read_text(encoding='utf8'))
TEST_TIME=datetime.fromisoformat(LIVE['testedAt'].replace('Z','+00:00')).astimezone(timezone(timedelta(hours=7))).strftime('%d/%m/%Y lúc %H:%M')
for name,file in [('Arial','arial.ttf'),('Arial-Bold','arialbd.ttf'),('Arial-Italic','ariali.ttf')]:pdfmetrics.registerFont(TTFont(name,str(Path('C:/Windows/Fonts')/file)))
pdfmetrics.registerFontFamily('Arial',normal='Arial',bold='Arial-Bold',italic='Arial-Italic',boldItalic='Arial-Bold')
GREEN=colors.HexColor('#174f46');INK=colors.HexColor('#20382f');MUTED=colors.HexColor('#68776f');PALE=colors.HexColor('#edf3e7');LINE=colors.HexColor('#dfe7dc');AMBER=colors.HexColor('#fff2dd')
W,H=A4;CW=W-96
styles=getSampleStyleSheet()
styles.add(ParagraphStyle(name='BodyVN',fontName='Arial',fontSize=10.3,leading=15.4,textColor=INK,spaceAfter=8))
styles.add(ParagraphStyle(name='SmallVN',parent=styles['BodyVN'],fontSize=8.5,leading=12.4,spaceAfter=6,textColor=MUTED))
styles.add(ParagraphStyle(name='TitleVN',fontName='Arial-Bold',fontSize=25,leading=32,textColor=colors.black,spaceAfter=15))
styles.add(ParagraphStyle(name='H1VN',fontName='Arial-Bold',fontSize=18,leading=24,textColor=colors.black,spaceAfter=13))
styles.add(ParagraphStyle(name='H2VN',fontName='Arial-Bold',fontSize=12.2,leading=17,textColor=GREEN,spaceBefore=9,spaceAfter=7,keepWithNext=True))
styles.add(ParagraphStyle(name='TableVN',parent=styles['BodyVN'],fontSize=9,leading=13,spaceAfter=0))
styles.add(ParagraphStyle(name='CaptionVN',parent=styles['SmallVN'],alignment=TA_CENTER,spaceBefore=6,spaceAfter=10))
styles.add(ParagraphStyle(name='Kicker',fontName='Arial-Bold',fontSize=9,leading=13,textColor=GREEN,spaceAfter=13))

def p(text,style='BodyVN'):return Paragraph(text,styles[style])
def h(text):return p(text,'H1VN')
def sub(text):return p(text,'H2VN')
def bullet(text):return p('• '+text)
def steps(items):return [p(f'<b>{i}.</b> {text}') for i,text in enumerate(items,1)]
def box(text,w=CW,bg=PALE):
 t=Table([[p(text)]],colWidths=[w]);t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,-1),bg),('BOX',(0,0),(-1,-1),.6,LINE),('LEFTPADDING',(0,0),(-1,-1),13),('RIGHTPADDING',(0,0),(-1,-1),13),('TOPPADDING',(0,0),(-1,-1),11),('BOTTOMPADDING',(0,0),(-1,-1),6)]));return t
def table(headers,rows,widths=None):
 data=[[p('<b>'+escape(str(v))+'</b>','TableVN') for v in headers]]+[[p(str(v),'TableVN') for v in row] for row in rows]
 t=Table(data,colWidths=widths or [CW/len(headers)]*len(headers),repeatRows=1,hAlign='LEFT')
 t.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('BACKGROUND',(0,0),(-1,0),PALE),('LINEBELOW',(0,0),(-1,0),.7,LINE),('LINEBELOW',(0,1),(-1,-1),.35,LINE),('LEFTPADDING',(0,0),(-1,-1),9),('RIGHTPADDING',(0,0),(-1,-1),9),('TOPPADDING',(0,0),(-1,-1),8),('BOTTOMPADDING',(0,0),(-1,-1),8)]));return t
def image(name,width=CW,maxheight=300,crop=None):
 path=QA/(name+'.png')
 if crop:
  target=TMP/(name+'-crop.png');im=PILImage.open(path);im.crop(crop).save(target);path=target
 im=PILImage.open(path);scale=min(width/im.width,maxheight/im.height);return Image(str(path),width=im.width*scale,height=im.height*scale,hAlign='CENTER')
def caption(text):return p(text,'CaptionVN')
def pair(left,right,width=CW):
 t=Table([[left,right]],colWidths=[width/2,width/2]);t.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('ALIGN',(0,0),(-1,-1),'CENTER'),('LEFTPADDING',(0,0),(-1,-1),7),('RIGHTPADDING',(0,0),(-1,-1),7)]));return t
def wrap(text,width,font='Arial',size=9.6):
 result=[]
 for para in text.split('\n'):
  line=''
  for word in para.split():
   trial=(line+' '+word).strip()
   if pdfmetrics.stringWidth(trial,font,size)>width and line:result.append(line);line=word
   else:line=trial
  result.append(line)
 return result
def node(d,x,y,w,hh,title,body='',fill=PALE):
 d.add(Rect(x,y,w,hh,rx=9,ry=9,fillColor=fill,strokeColor=LINE,strokeWidth=.7))
 lines=wrap(title,w-18,'Arial-Bold',10.2)+(['']+wrap(body,w-18,'Arial',9.1) if body else [])
 total=len(lines)*12;top=y+(hh+total)/2-10
 title_lines=len(wrap(title,w-18,'Arial-Bold',10.2))
 for i,line in enumerate(lines):d.add(String(x+w/2,top-i*12,line,fontName='Arial-Bold' if i<title_lines else 'Arial',fontSize=10.2 if i<title_lines else 9.1,fillColor=INK,textAnchor='middle'))
def arrow(d,x1,y1,x2,y2,label=None):
 d.add(Line(x1,y1,x2,y2,strokeColor=GREEN,strokeWidth=1.2));angle=math.atan2(y2-y1,x2-x1);a=6
 d.add(Polygon([x2,y2,x2-a*math.cos(angle-.5),y2-a*math.sin(angle-.5),x2-a*math.cos(angle+.5),y2-a*math.sin(angle+.5)],fillColor=GREEN,strokeColor=GREEN))
 if label:d.add(String((x1+x2)/2,(y1+y2)/2+7,label,fontName='Arial',fontSize=8,fillColor=MUTED,textAnchor='middle'))
def pipeline(items):
 d=Drawing(CW,100);gap=18;n=len(items);ww=(CW-gap*(n-1))/n
 for i,(title,body) in enumerate(items):
  x=i*(ww+gap);node(d,x,10,ww,80,title,body)
  if i<n-1:arrow(d,x+ww+2,50,x+ww+gap-2,50)
 return d
def architecture():
 d=Drawing(CW,285);ww=143;gap=35
 node(d,0,135,ww,87,'Trình duyệt và PWA','Giao diện, ảnh, micro\nCookie phiên HttpOnly')
 node(d,178,135,ww,87,'Máy chủ trên Render','Node.js + Express\nXác thực và phân quyền')
 node(d,356,135,ww,87,'SkyTruong API','Chat và ảnh\nResearch và Voice')
 arrow(d,145,178,176,178);arrow(d,323,178,354,178)
 node(d,178,10,ww,76,'SQLite và tệp','Tài khoản, gia đình\nChat, ảnh, bản ghi')
 arrow(d,249,133,249,89)
 d.add(Line(72,224,72,255,strokeColor=GREEN));d.add(Line(72,255,428,255,strokeColor=GREEN));arrow(d,428,255,428,225)
 d.add(String(249,269,'Voice: WebSocket với token phiên ngắn hạn',fontName='Arial',fontSize=8.4,fillColor=MUTED,textAnchor='middle'))
 return d
def accounts_flow():
 d=Drawing(CW,305)
 for x,title in [(0,'Người tạo gia đình'),(268,'Người nhận mã')]:node(d,x,252,231,43,title)
 left=[('Đăng ký hoặc đăng nhập','Tài khoản có email'),('Vào trong ứng dụng','Chưa tự tạo gia đình'),('Tạo gia đình và lấy mã','Trở thành chủ gia đình')]
 right=[('Nhập mã gia đình','Chưa tạo hồ sơ'),('Nhập tên hoặc vai trò','Không cần email'),('Enter và vào ngay','Hồ sơ ẩn danh active')]
 for x,items in [(0,left),(268,right)]:
  for i,(title,body) in enumerate(items):
   y=173-i*77;node(d,x,y,231,59,title,body)
   arrow(d,x+115.5,y+77,x+115.5,y+62)
 return d
def database_diagram():
 d=Drawing(CW,240)
 node(d,5,174,145,56,'accounts','Tài khoản email')
 node(d,177,174,145,56,'members','Hồ sơ trong gia đình')
 node(d,349,174,145,56,'families','Gia đình và mã mời')
 arrow(d,152,202,174,202);arrow(d,347,202,325,202)
 node(d,177,88,145,56,'threads','Chủ sở hữu + chia sẻ');arrow(d,249,171,249,147)
 for x,title,body in [(5,'messages','Nội dung và nguồn'),(177,'files','Ảnh và audio'),(349,'meals','Ngày và mức ăn')]:
  node(d,x,5,145,52,title,body)
  d.add(Line(249,87,249,70,strokeColor=GREEN));d.add(Line(249,70,x+72.5,70,strokeColor=GREEN));arrow(d,x+72.5,70,x+72.5,60)
 return d
def voice_diagram():
 d=Drawing(CW,210)
 for x,title,body in [(0,'Micro của bạn','AudioWorklet\nPCM16 24 kHz'),(178,'Realtime','gpt-realtime-2.1\nÂm thanh đầu vào'),(356,'Phản hồi AI','Text + TTS\nPCM16 48 kHz')]:node(d,x,117,143,80,title,body)
 arrow(d,145,157,176,157);arrow(d,323,157,354,157)
 node(d,90,5,320,65,'Lưu lịch sử trên máy chủ','Giọng bạn theo phiên + giọng AI theo phản hồi\nBản chép lời và chat, nếu nhận được từ provider')
 arrow(d,72,115,154,73);arrow(d,428,115,344,73)
 return d
def footer(kind):
 def draw(c,doc):
  c.saveState();c.setFillColor(MUTED);c.setFont('Arial',8);c.drawString(48,H-28,'AN NHIÊN  |  '+kind);c.drawString(48,27,'Bản kiểm tra ngày 02/12/2026  •  annhienvn.onrender.com');c.drawRightString(W-48,27,str(doc.page));c.restoreState()
 return draw
def build(name,story,kind):
 doc=SimpleDocTemplate(str(OUT/name),pagesize=A4,rightMargin=48,leftMargin=48,topMargin=51,bottomMargin=46,title=kind+' An Nhiên',author='Dự án An Nhiên')
 doc.build(story,onFirstPage=footer(kind),onLaterPages=footer(kind))
def newpage(story,title):story.extend([PageBreak(),h(title)])

report=[]
report += [p('TÀI LIỆU CÔNG NGHỆ','Kicker'),p('Báo cáo công nghệ và nguyên lý hoạt động An Nhiên','TitleVN'),p('Web và ứng dụng cài từ trình duyệt dành cho gia đình chăm sóc người cao tuổi.'),Spacer(1,10),box('<b>Kết luận kiểm tra</b><br/>Bản web đã hoạt động tại https://annhienvn.onrender.com. Luồng tài khoản trước, tạo gia đình trong app và vào ẩn danh bằng mã đã được kiểm tra trực tiếp. Chat, ảnh và research có nguồn hoạt động. Voice thật đang cần bổ sung khóa TTS hoặc khóa Voice Chat phù hợp.'),Spacer(1,15)]
report += [sub('Phạm vi và cách đọc'),p('Tài liệu giải thích công nghệ, nơi lưu dữ liệu, đường đi của một yêu cầu và cách phân quyền. Các sơ đồ mô tả chính bản đã triển khai, không mô tả một hệ thống cảm biến hoặc mô hình chẩn đoán bệnh đã được huấn luyện riêng.'),table(['Nhóm chức năng','Đầu vào và đầu ra chính'],[
 ('Bữa ăn','Ảnh + lời nhắn → nhận xét bằng chat; mức ăn do người dùng xác nhận được ghi vào nhật ký.'),
 ('Bạn đồng hành','Chat hoặc giọng nói → phản hồi AI; gồm tâm sự, trò nhớ từ và chế độ thử nhận xét tiếng ho.'),
 ('Thuốc và xét nghiệm','Ảnh/text → đọc thông tin, tra cứu web, giải thích và dẫn nguồn.'),
 ('Gia đình','Tài khoản chủ + mã mời → hồ sơ thành viên, phân quyền và lịch sử theo từng người.')],[130,CW-130]),Spacer(1,13),p(f'<b>Địa chỉ:</b> <link href="https://annhienvn.onrender.com">https://annhienvn.onrender.com</link><br/><b>Mã ứng dụng được đối chiếu:</b> 6a71561<br/><b>Kiểm tra trực tiếp:</b> {TEST_TIME} theo giờ Việt Nam và Thái Lan.','SmallVN')]

newpage(report,'1 Hai cách bắt đầu sử dụng')
report += [p('Đăng ký tạo ra tài khoản đăng nhập. Gia đình là một nhóm dữ liệu riêng được tạo sau khi người dùng đã vào app. Hai thao tác này độc lập; hệ thống không âm thầm tạo gia đình tại màn đăng ký.'),accounts_flow(),caption('Sơ đồ 1  Tài khoản được tạo trước còn gia đình được tạo ở bên trong app'),sub('Hồ sơ ẩn danh là gì'),p('Người nhận mã không phải đăng ký email hoặc mật khẩu. Sau khi nhập mã hợp lệ, họ nhập tên hoặc vai trò như Bố, Mẹ, Con. Máy chủ tạo hồ sơ có mã định danh riêng và trạng thái hoạt động ngay. Cookie ghi nhớ hồ sơ trên thiết bị; đây không phải kết nối tạm không lưu dữ liệu.'),table(['Khái niệm','Ý nghĩa'],[
 ('Tên hiển thị','Tên để người nhà nhận ra. Có thể trùng; ID trong hệ thống vẫn khác nhau.'),('Vai trò trong nhà','Bố, Mẹ, Bà, Con... Chỉ là mô tả quan hệ, không tự cấp quyền quản lý.'),('Quyền quản trị','Chủ gia đình, người quản lý, thành viên. Máy chủ kiểm tra quyền ở mỗi yêu cầu.')],[130,CW-130]),p('Đăng xuất hoặc đổi thiết bị rồi nhập mã sẽ tạo hồ sơ ẩn danh mới. Chỉ trùng tên không đủ để khôi phục lịch sử của hồ sơ trước.','SmallVN')]

newpage(report,'2 Kiến trúc và công nghệ')
report += [architecture(),caption('Sơ đồ 2  Giao diện gọi máy chủ còn khóa API dài hạn chỉ nằm phía máy chủ'),table(['Thành phần','Công nghệ','Công việc'],[
 ('Giao diện','HTML5, CSS, JavaScript module','Hiển thị màn hình, biểu mẫu, chat, ảnh và thao tác gia đình.'),('Ứng dụng PWA','Manifest và Service Worker','Cài từ trình duyệt, mở độc lập, tải vỏ giao diện khi mất mạng.'),('Máy chủ','Node.js 24 và Express 5','Nhận API, kiểm tra phiên, phân quyền, lưu dữ liệu và gọi AI.'),('Cơ sở dữ liệu','SQLite qua node:sqlite, WAL','Lưu bảng tài khoản, gia đình, hồ sơ, cuộc chat và nhật ký.'),('Tệp','Thư mục DATA_DIR/uploads','Lưu ảnh và bản ghi âm; metadata nằm trong SQLite.'),('AI','SkyTruong API tương thích OpenAI','Responses cho chat/ảnh/research; model mặc định gpt-6.2-sol.'),('Voice','WebSocket, Web Audio, AudioWorklet','Trao đổi audio theo luồng với gpt-realtime-2.1 khi khóa có quyền.'),('Kiểm thử','Playwright và script Node.js','Kiểm tra luồng web, API, quyền truy cập và ảnh chụp giao diện.')],[86,145,CW-231]),p('Đây là một ứng dụng web thống nhất, không có hai bộ mã nguồn riêng cho Android và web. Không cần đưa khóa API vào ứng dụng đã cài; PWA vẫn gọi cùng máy chủ qua HTTPS.','SmallVN')]

newpage(report,'3 Dữ liệu được tổ chức như thế nào')
report += [database_diagram(),caption('Sơ đồ 3  Hồ sơ thành viên là cầu nối giữa gia đình và lịch sử chăm sóc'),table(['Bảng hoặc nhóm','Thông tin lưu'],[
 ('accounts','Email, tên tài khoản, mật khẩu đã băm, thời điểm tạo. Tài khoản có thể chưa có gia đình.'),('families và members','Tên nhóm, mã mời; tên/vai trò trong nhà/quyền của từng hồ sơ. Hồ sơ ẩn danh không cần email.'),('account_sessions','Phiên đăng nhập tài khoản; lưu băm token và hạn dùng, không lưu mật khẩu trong cookie.'),('family_sessions','Phiên của hồ sơ tham gia bằng mã và các phiên cũ còn tương thích.'),('threads và messages','Chủ sở hữu, gia đình, loại tính năng, cờ chia sẻ, tin nhắn và nguồn trích dẫn.'),('files và meals','Tên/loại/kích thước tệp; đường dẫn nội bộ theo ID. Nhật ký lưu bữa, ngày và tỷ lệ ăn được xác nhận.')],[137,CW-137]),sub('Tách dữ liệu theo gia đình'),p('Một cuộc trò chuyện mang family_id và member_id. Máy chủ chỉ trả về dữ liệu của chính người dùng hoặc dữ liệu trong cùng gia đình đã chia sẻ cho người có quyền quản lý. Đường dẫn tải ảnh/audio cũng kiểm tra lại quyền; biết URL tệp không đủ để đọc tệp.'),p('Dữ liệu cũ chưa có chủ sở hữu được giữ trong DB nhưng không tự gán cho gia đình đầu tiên đăng ký. Các hồ sơ cũ đang chờ duyệt được chuyển hoạt động để áp dụng luồng vào ngay.','SmallVN')]

newpage(report,'4 Xác thực và phân quyền')
report += [pipeline([('Đăng nhập','Kiểm tra email\nvà mật khẩu'),('Tạo phiên','Cookie chứa token\nngẫu nhiên'),('Mỗi yêu cầu','Kiểm tra phiên\nvà phạm vi dữ liệu')]),sub('Các lớp bảo vệ đang có'),p('Mật khẩu được xử lý bằng scrypt với salt riêng. Máy chủ lưu kết quả băm thay vì mật khẩu gốc. Cookie phiên có HttpOnly, SameSite=Strict và Secure khi chạy production; máy chủ lưu băm token. Khi xóa thành viên, các phiên của hồ sơ bị thu hồi.'),p('Helmet đặt các chính sách bảo vệ nội dung. Backend kiểm tra Origin với thao tác thay đổi dữ liệu, giới hạn lượt đăng ký/đăng nhập/chat/voice, kiểm tra kiểu và chữ ký tệp ảnh. Nội dung AI được dựng thành phần tử DOM, không chạy HTML do AI hoặc người dùng chèn vào.'),table(['Thao tác','Chủ','Quản lý','Thành viên'],[
 ('Đổi mã mời hoặc tên gia đình','Có','Không','Không'),('Giao hoặc gỡ quyền quản lý','Có','Không','Không'),('Xóa thành viên thường','Có','Có','Không'),('Xóa chủ gia đình','Không','Không','Không'),('Xem nội dung tự tạo','Có','Có','Có'),('Xem nội dung người khác đã chia sẻ','Có','Có','Không'),('Xem tâm sự chưa chia sẻ của người khác','Không','Không','Không'),('Sửa hoặc xóa cuộc chat của người khác','Không','Không','Không')],[CW-168,56,56,56]),Spacer(1,10),box('<b>Mặc định chia sẻ:</b> Bữa ăn và thuốc/xét nghiệm được chia sẻ với người quản lý. Mục đồng hành, gồm tâm sự và audio, mặc định riêng tư. Chủ gia đình không được bỏ qua lựa chọn riêng tư này.')]

newpage(report,'5 Nguyên lý theo dõi bữa ăn')
report += [pipeline([('Người dùng','Ảnh trước/sau\nvà ghi chú'),('AI','Nhận diện và\nnhận xét ảnh'),('Người dùng','Xác nhận tỷ lệ ăn\nvà lưu nhật ký')]),table(['Giai đoạn','Cách xử lý thực tế'],[
 ('Nhập ảnh','Tối đa 4 ảnh/lượt. Giao diện nhận JPEG/PNG/WebP, giới hạn ảnh gốc 20 MB; thu cạnh dài tối đa 1.800 px và nén JPEG chất lượng 0,85.'),('Kiểm tra và gửi','Backend kiểm tra định dạng/chữ ký ảnh và giới hạn dữ liệu. Ảnh + chat được lưu, sau đó gửi Responses API với hướng dẫn riêng cho bữa ăn.'),('Phân tích','AI mô tả món nhìn thấy, độ cân đối và lượng còn lại nếu có đủ ảnh. Một ảnh không chứng minh đã ăn bao nhiêu; không suy ra thực phẩm an toàn chỉ từ ảnh.'),('Xác nhận','Người dùng chọn hết, ¾, ½, ¼, không ăn hoặc chưa xác nhận. Con số được lưu là tự xác nhận, không phải phép đo calo từ AI.'),('Theo dõi','Biểu đồ lấy trung bình tỷ lệ các bữa đã xác nhận của chính thành viên trong từng ngày; bỏ qua bữa chưa xác nhận.')],[95,CW-95]),sub('Ví dụ cách tính'),box('Một ngày ghi nhận bữa sáng 100%, bữa trưa 50%, bữa tối chưa xác nhận. Giá trị trên biểu đồ là (100 + 50) ÷ 2 = <b>75%</b>. Đây là trung bình tỷ lệ ăn được khai báo, không phải đã đủ 75% nhu cầu dinh dưỡng.'),Spacer(1,9),p('AI có thể nhận xét xu hướng từ nhật ký gần đây của chính thành viên. Hiện app chưa có quy tắc cảnh báo suy dinh dưỡng đã kiểm chứng, chưa đo trọng lượng món ăn và không tự giám sát tủ lạnh/thùng rác.','SmallVN')]

newpage(report,'6 Trò chuyện và xử lý giọng nói')
report += [p('Chat văn bản dùng lịch sử gần nhất trong cuộc trò chuyện và hướng dẫn ngắn, tôn trọng người cao tuổi. Hoạt động rèn trí nhớ là trò chơi hội thoại, không phải bài kiểm tra nhận thức chuẩn hóa.'),voice_diagram(),caption('Sơ đồ 4  Audio thật đi vào Realtime còn transcript chỉ là một phần lịch sử'),table(['Chi tiết','Cấu hình đang dùng'],[
 ('Tạo phiên','Backend gọi /voice/sessions; trình duyệt chỉ nhận token ngắn hạn dùng cho WebSocket, không nhận khóa dài hạn.'),('Âm thanh đầu vào','PCM16 little-endian, một kênh, 24.000 Hz; mỗi khung 40 ms có 960 mẫu, tương đương 1.920 byte.'),('Âm thanh đầu ra','TTS PCM16 một kênh, 48.000 Hz. Trình duyệt xếp hàng phát theo response_id.'),('Điều khiển','server_vad cho hội thoại; chế độ confirmed khi ghi ho riêng. Có tắt mic, ngắt lời AI, bật lại âm thanh, kết thúc.'),('Lưu lịch sử','MediaRecorder giữ giọng người dùng theo phiên; audio AI được ghép thành WAV theo phản hồi. Transcript và chat lưu khi provider trả sự kiện tương ứng.')],[120,CW-120]),Spacer(1,8),box('<b>Trạng thái kiểm tra trên Render:</b> tạo phiên Voice trả lỗi <b>tts_key_required</b>. Phải thêm khóa TTS phù hợp hoặc khóa Voice Chat. Chat, ảnh và research vẫn chạy. Không gọi kết quả mô phỏng là đã kiểm chứng Voice thật.',bg=AMBER)]

newpage(report,'7 Tiếng ho và giới hạn phân tích âm thanh')
report += [p('Tính năng tiếng ho dùng cùng màn Bạn đồng hành nhưng có nút ghi riêng. Không có mô hình âm học y khoa độc lập trong mã nguồn. Âm thanh được gửi cho Realtime để thử nhận xét; việc API nhận được âm thanh không chứng minh nó chẩn đoán được bệnh.'),pipeline([('Bật ghi riêng','Đồng ý lưu âm\nvà cho phép mic'),('Nhận lượt âm','VAD phát hiện\nmột đoạn âm thanh'),('Yêu cầu nhận xét','Người dùng xác nhận\nhoặc hết 20 giây')]),sub('Vì sao phải ghi âm thật'),p('Bản chép lời thường không giữ tiếng ho, độ khàn hoặc âm thở. Hệ thống không thể dùng transcript đơn thuần để kết luận đặc điểm âm học. Trong chế độ ghi ho, app tắt các tùy chọn giảm nhiễu/điều chỉnh âm tự động để hạn chế làm mất âm thanh cần nghe.'),table(['Tình huống','Ứng xử của app'],[
 ('Nhận được lượt âm thanh','Gửi yêu cầu phản hồi ở chế độ confirmed. AI được hướng dẫn nêu điều không chắc và hỏi thêm triệu chứng.'),('Không có lượt được VAD ghi nhận','Thông báo chưa thể nhận xét, không tạo kết luận giả. Bản ghi gốc vẫn được giữ nếu lưu thành công.'),('Khóa Voice chưa có quyền/TTS','Hiện lỗi cấu hình. Có thể tiếp tục chat văn bản về thời gian ho, sốt, khó thở và bệnh nền.'),('Có dấu hiệu nặng','Giao diện nhắc gọi 115/đến cấp cứu khi khó thở nặng, đau ngực, tím tái hoặc ho ra máu nhiều.')],[150,CW-150]),sub('Không suy rộng kết quả'),p('Bản hiện tại chưa được kiểm chứng để phát hiện viêm phổi, Alzheimer, Parkinson hoặc dự báo đột quỵ qua giọng nói. Không có ngưỡng độ chính xác, độ nhạy/đặc hiệu hoặc bộ dữ liệu lâm sàng đã được đánh giá. Cảnh báo trong chat là hỗ trợ trao đổi thông tin, không thay thế thăm khám.'),p('Lưu âm thanh là thao tác có sự đồng ý. Cần bấm Kết thúc và đợi lưu xong; đóng tab hoặc mất mạng đột ngột có thể làm mất phần âm thanh chưa tải lên.','SmallVN')]

newpage(report,'8 Research thuốc và giải thích xét nghiệm')
report += [pipeline([('Ảnh và text','Tên thuốc/chỉ số\nliều và bệnh nền'),('AI và web_search','Đọc ảnh, tra nguồn\nđối chiếu thông tin'),('Chat có nguồn','Giải thích, trích dẫn\nvà câu hỏi tiếp theo')]),p('Mục Thuốc & xét nghiệm gọi Responses API với công cụ web_search và yêu cầu dùng công cụ. Máy chủ lấy phần trả lời và các URL trích dẫn thực sự trong kết quả API, lưu cùng tin nhắn rồi hiển thị thành liên kết. Việc tra cứu không chỉ là một câu trả lời tự nhận đã tìm kiếm.'),table(['Nhiệm vụ','Nguyên tắc'],[
 ('Đọc đơn thuốc','Nhận diện tên/hoạt chất, hàm lượng, liều nhìn thấy. Phần không rõ phải hỏi xác nhận; không đoán tên thuốc từ chữ mờ.'),('Tương tác thuốc','Đối chiếu các cặp thuốc, trùng hoạt chất và thông tin nguy cơ từ nguồn như MedlinePlus, NHS, FDA hoặc DailyMed. Không tìm thấy tương tác không đồng nghĩa an toàn.'),('Đọc xét nghiệm','Giữ đúng số, đơn vị và khoảng tham chiếu in trên phiếu; nêu thiếu tuổi, bối cảnh hoặc thông tin cần thiết.'),('Phản hồi','Giải thích dễ hiểu, kèm nguồn, không kê đơn hoặc yêu cầu tự ngừng/đổi thuốc.')],[130,CW-130]),sub('Ví dụ kiểm tra trực tiếp'),p('Câu hỏi thử về aspirin dùng cùng warfarin đã có web_search và trả nguồn “Warfarin: MedlinePlus Drug Information”. Đây là bằng chứng đường tra cứu và trích dẫn hoạt động, không phải chứng nhận mọi tương tác thuốc đều được nhận diện.'),p('<link href="https://medlineplus.gov/druginfo/meds/a682277.html">Nguồn đã nhận trong phiên kiểm tra: medlineplus.gov/druginfo/meds/a682277.html</link>','SmallVN'),box('Không gửi ảnh bị cắt tên thuốc, mất đơn vị hoặc mờ. Luôn kiểm tra lại dữ liệu AI đọc ra trước khi dùng phần giải thích; với quyết định điều trị, trao đổi bác sĩ hoặc dược sĩ.')]

newpage(report,'9 Triển khai và lưu trữ trên Render')
report += [p('GitHub giữ mã nguồn, Render chạy máy chủ Node.js và phục vụ website qua HTTPS. Người dùng mở cùng URL bằng web hoặc PWA. Việc cài PWA lên điện thoại không đưa SQLite và máy chủ AI xuống điện thoại.'),table(['Thiết lập','Giá trị hoặc nguyên tắc'],[
 ('Build / Start','npm ci --omit=dev  /  npm start'),('Runtime','Node.js 24 theo yêu cầu dự án; Health check /health.'),('Khóa AI','SKYTRUONG_API_KEY là secret phía server. Model chat mặc định gpt-6.2-sol, có thể đổi qua SKYTRUONG_CHAT_MODEL.'),('Voice','SKYTRUONG_VOICE_API_KEY, SKYTRUONG_TTS_API_KEY và SKYTRUONG_VOICE_ID theo loại gói được cấp.'),('Thư mục dữ liệu','DATA_DIR chứa care.sqlite và uploads. Không đưa thư mục này hoặc .env.local lên GitHub.'),('Một instance','SQLite trên ổ gắn cục bộ phù hợp một instance; nhiều instance cần tầng DB/tệp dùng chung.')],[128,CW-128]),sub('Hai lựa chọn lưu trữ cần phân biệt'),table(['Phương án','Hệ quả'],[
 ('Render Free + dữ liệu tạm','Phù hợp demo. Nếu DATA_DIR nằm ở /tmp hoặc filesystem tạm, tài khoản, room, ảnh và lịch sử có thể mất sau deploy/restart. Gói thực tế cần kiểm tra trong Dashboard.'),('Render có persistent disk','Repo render.yaml đề xuất Starter + disk tại /var/data. Dữ liệu cần nằm đúng mount path. Vẫn cần quy trình sao lưu.'),('Miễn phí nhưng lưu ngoài','Có thể chuyển sang DB và kho tệp ngoài, ví dụ Supabase. Đây là phương án tiếp theo, chưa được tích hợp trong bản hiện tại.')],[160,CW-160]),sub('PWA và ngoại tuyến'),p('Manifest khai báo tên/icon và chế độ standalone. Service Worker giữ vỏ giao diện theo hướng ưu tiên mạng. Các đường /api, ảnh sức khỏe và bản ghi âm không được cache. Khi mất mạng, có thể mở vỏ app; AI, xác thực và tải lịch sử vẫn cần mạng.')]

newpage(report,'10 Kết quả kiểm tra trên website thật')
live_rows=[('Đối chiếu deploy','PASS','Ba tệp app.js, index.html, sw.js khớp mã ứng dụng 6a71561.'),('Đăng ký và tạo gia đình','PASS','Đăng ký xong chưa có room; tạo bên trong app thì nhận mã và quyền chủ.'),('Vào bằng mã','PASS','Mã trước, vai trò sau, Enter vào ẩn danh ngay; reload giữ hồ sơ.'),('Quyền riêng tư','PASS','Chủ không đọc được chat/audio riêng tư; chia sẻ và thu hồi có hiệu lực.'),('Chat và ảnh','PASS','API thật trả chat; ảnh được lưu/đọc; nhật ký đổi tỷ lệ 50% → 75% và còn sau reload.'),('Research thuốc','PASS','Có lượt tìm kiếm thực và nguồn MedlinePlus.'),('PWA và mobile','PASS','Manifest/icon/service worker và vỏ offline; không tràn ngang trong phiên mobile.'),('Voice thật','BỊ CHẶN','Backend trả HTTP 502 với mã tts_key_required; chưa hội thoại audio thật.'),('JavaScript','PASS','Không có lỗi JavaScript chưa xử lý trong phiên test.')]
report += [p(f'Kiểm tra trực tiếp tại <link href="https://annhienvn.onrender.com">annhienvn.onrender.com</link> vào {TEST_TIME} (UTC+7). Trình duyệt tự động chạy các bước thật, không mô phỏng API chat/ảnh/research trong các ca này.'),table(['Nhóm','Kết quả','Bằng chứng chính'],live_rows,[111,62,CW-173]),Spacer(1,10),p('Các ca lưu Voice, transcript và tình huống không VAD đã có kiểm thử mô phỏng ở bộ hồi quy local. Không đánh đồng chúng với việc Voice hoạt động trên Render. Cài đặt PWA lên thiết bị Android/iPhone thật và độ chính xác y khoa chưa được kiểm chứng trong phiên này.'),p('Sau test, lịch sử thử được xóa, hồ sơ khách thử bị thu hồi và mã mời xuất hiện trong ảnh được đổi. Tài khoản chủ minh họa còn tồn tại; không dùng dữ liệu bệnh nhân thật.','SmallVN')]

newpage(report,'11 Vận hành tiếp theo và tài liệu tham chiếu')
report += [table(['Ưu tiên','Việc cần làm','Lý do'],[
 ('1','Chọn lưu trữ bền vững và sao lưu','Không để người dùng mất tài khoản/lịch sử khi server restart.'),('2','Cấp khóa Voice Chat/TTS đúng quyền','Hoàn tất kiểm thử audio thật; xử lý giới hạn phiên và hạn mức.'),('3','Bổ sung xác minh/khôi phục email','Giảm rủi ro mất quyền truy cập tài khoản chủ; hiện chưa có gửi email khôi phục.'),('4','Thử với ảnh bữa ăn/đơn thuốc đa dạng','Đánh giá đọc chữ, món ăn và phản hồi thực tế; không suy diễn độ chính xác từ vài ảnh thử.'),('5','Đánh giá lâm sàng nếu muốn cảnh báo bệnh','Cần dữ liệu phù hợp, chuyên gia và tiêu chí đánh giá trước khi dùng giọng/ho để phát hiện bệnh.')],[47,195,CW-242]),sub('Các điểm vào mã nguồn'),table(['Tệp','Đọc để hiểu'],[
 ('family.mjs','Đăng ký/đăng nhập, tạo gia đình sau đăng nhập, nhập mã, phiên và vai trò.'),('server.mjs','API chăm sóc, lưu trữ, kiểm tra quyền theo thread, gọi AI và research.'),('public/app.js','Màn hình, biểu mẫu, ảnh, chat, trạng thái Voice và thao tác người dùng.'),('public/skytruong-voice-client.js','WebSocket, token phiên, hàng audio, ngắt lời và dọn tài nguyên.'),('public/audio-capture.js và sw.js','Đổi mẫu âm thanh; cache vỏ PWA và loại API khỏi cache.')],[190,CW-190]),sub('Nguồn đối chiếu'),p('<link href="https://github.com/useryoune-cell/annhienvn/tree/6a71561">Mã ứng dụng được kiểm tra trên GitHub</link><br/><link href="https://app.skytruong.com/docs/voice-chat">Hướng dẫn Voice Chat của SkyTruong</link> (cần đăng nhập)<br/><link href="https://nodejs.org/docs/latest-v24.x/api/sqlite.html">Node.js SQLite</link> • <link href="https://expressjs.com/">Express</link> • <link href="https://www.sqlite.org/wal.html">SQLite WAL</link><br/><link href="https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps">MDN về PWA</link> • <link href="https://render.com/docs/free">Render Free</link>','SmallVN'),p('Thuật ngữ ngắn: API là cửa giao tiếp giữa các phần mềm; backend là máy chủ; cookie phiên là thẻ nhận diện trình duyệt; transcript là bản chép lời; TTS là chuyển chữ thành giọng nói; VAD là nhận biết một lượt âm thanh/giọng nói.','SmallVN')]

guide=[]
guide += [p('DÀNH CHO CHỦ GIA ĐÌNH VÀ NGƯỜI THÂN','Kicker'),p('Hướng dẫn sử dụng An Nhiên từng bước','TitleVN'),p('Mở website, tạo gia đình, mời người thân và dùng các tính năng chăm sóc.'),box('<b>Địa chỉ truy cập</b><br/><link href="https://annhienvn.onrender.com">https://annhienvn.onrender.com</link><br/>Bạn có thể dùng ngay trên trình duyệt. Cài app từ trình duyệt là tùy chọn, không bắt buộc.'),Spacer(1,12),image('01-entry',width=CW,maxheight=235),caption('Màn hình mở đầu của website đã triển khai'),table(['Bạn thuộc trường hợp nào','Chọn gì'],[
 ('Muốn tạo gia đình của mình','Chọn Đăng ký nếu chưa có tài khoản. Vào app xong mới tạo gia đình.'),('Đã đăng ký tài khoản','Chọn Đăng nhập, nhập email và mật khẩu đã dùng.'),('Được người nhà gửi mã','Chọn Nhập mã gia đình. Bạn vào ẩn danh, không cần đăng ký email.')],[163,CW-163]),p('Các ảnh là hồ sơ minh họa. Mã xuất hiện trong ảnh không phải mã để bạn sử dụng; mỗi gia đình có mã riêng. Bản hướng dẫn được đối chiếu với website ngày 02/12/2026.','SmallVN')]

newpage(guide,'1 Đăng ký rồi tạo gia đình bên trong app')
guide += steps(['Ở màn đầu, bấm <b>Đăng ký</b>. Nhập tên, email và mật khẩu ít nhất 8 ký tự. Bấm <b>Đăng ký tài khoản</b>.','Bạn vào màn Tổng quan. Lúc này <b>tài khoản đã có nhưng chưa có gia đình</b>; không cần nhập tên gia đình ở màn đăng ký.','Bấm <b>Tạo gia đình</b> trong thông báo đầu trang, hoặc mở mục <b>Gia đình</b>.','Nhập tên gia đình; có thể nhập vai trò của bạn như Con hoặc Bố. Bấm <b>Tạo gia đình &amp; lấy mã</b>.','Mã mời 10 ký tự xuất hiện. Bạn là <b>Chủ gia đình</b>. Bấm <b>Sao chép mã</b> rồi gửi mã cho người thân bằng cách bạn thường dùng.'])
guide += [image('04-create-family',width=390,maxheight=210),caption('Form tạo gia đình chỉ nằm bên trong ứng dụng'),box('Ví dụ: bạn đăng ký tên An → vào app → đặt nhóm “Gia đình mình” → gửi mã cho Mẹ. Mẹ dùng mã để vào; Mẹ không cần email hoặc mật khẩu của bạn.'),Spacer(1,8),p('Lưu email và mật khẩu của chủ gia đình ở nơi bạn quản lý được. Hiện chưa có email khôi phục mật khẩu. Không gửi mật khẩu tài khoản chủ cùng với mã mời.','SmallVN')]

newpage(guide,'2 Người thân vào bằng mã và tên hoặc vai trò')
guide += steps(['Mở website. Chọn tab <b>Nhập mã gia đình</b>. Ban đầu chỉ có ô nhập mã.','Dán hoặc gõ mã người nhà gửi, bấm <b>Tiếp tục</b>. Nếu mã đúng, form tên/vai trò và tên gia đình hiện ra.','Nhập <b>tên hoặc vai trò</b>, hoặc nhập cả hai. Ví dụ chỉ nhập “Mẹ” ở ô vai trò cũng được; không bắt buộc có email.','Bấm <b>Vào gia đình</b> hoặc nhấn Enter. Hồ sơ của bạn được tạo và vào nhóm <b>ngay lập tức, không chờ duyệt</b>.'])
guide += [pair(image('06-code-first',width=210,maxheight=285,crop=(15,305,375,850)),image('07-anonymous-profile',width=210,maxheight=285,crop=(15,305,375,1000))),caption('Bước đầu chỉ nhập mã; bước sau mới nhập tên hoặc vai trò'),box('Hồ sơ ẩn danh được ghi nhớ trên trình duyệt này. Lần sau mở lại trên cùng thiết bị sẽ tiếp tục dùng hồ sơ. Đăng xuất, đổi thiết bị hoặc xóa dữ liệu trình duyệt có thể khiến bạn phải tạo hồ sơ mới; tên trùng không tự lấy lại lịch sử cũ.'),Spacer(1,8),p('Nhập mã khác: bấm “Nhập mã khác” để quay lại. Vai trò Bố/Mẹ/Con chỉ giúp nhận diện trong nhà; không tự cấp quyền quản lý.','SmallVN')]

newpage(guide,'3 Xem và quản lý gia đình')
guide += steps(['Bấm mục <b>Gia đình</b> ở thanh điều hướng. Chủ gia đình thấy mã mời và danh sách thành viên.','Bấm <b>Làm mới</b> nếu vừa có người thân tham gia. Người nhập đúng mã được vào ngay, không có danh sách chờ duyệt.','Dùng <b>Xem nhật ký</b> bên cạnh tên để mở lịch sử người đó đã chia sẻ. Hoặc vào Lịch sử và chọn Thành viên.','Chủ có thể <b>Giao quyền quản lý</b>, <b>Gỡ quyền quản lý</b> hoặc <b>Xóa thành viên</b>. Kiểm tra đúng tên/vai trò trước khi xác nhận.','Muốn đổi mã mời, bấm <b>Đổi mã mời</b>. Mã cũ không dùng để vào mới nữa, người đã ở trong gia đình vẫn còn.'])
guide += [table(['Bạn là ai','Bạn được làm gì'],[('Chủ gia đình','Đổi mã/tên gia đình, xóa thành viên, giao/gỡ quyền quản lý và xem dữ liệu được chia sẻ.'),('Người quản lý','Quản lý thành viên thường, theo dõi dữ liệu được chia sẻ; không đổi quyền của chủ hoặc tự nâng quyền.'),('Thành viên','Dùng hồ sơ và lịch sử của mình, quyết định chia sẻ nội dung với người quản lý.')],[120,CW-120]),Spacer(1,10),box('<b>Không xem lẫn tâm sự riêng:</b> chủ và người quản lý chỉ xem dữ liệu thành viên cho phép chia sẻ. Khi xem nội dung của người khác, khung chat ở chế độ chỉ đọc; muốn trò chuyện cho mình, bấm Bắt đầu mới.'),Spacer(1,8),p('Xóa thành viên thu hồi quyền truy cập nhưng không tự khôi phục hay gộp hồ sơ mới với hồ sơ cũ. Mã mời nên gửi cho đúng người thân.','SmallVN')]

newpage(guide,'4 Ghi bữa ăn bằng ảnh và chat')
guide += steps(['Chọn <b>Bữa ăn</b>. Trên điện thoại, tab <b>Chat &amp; ảnh</b> dùng gửi ảnh; tab <b>Ghi bữa ăn</b> dùng chọn bữa/ngày/tỷ lệ ăn.','Chọn bữa sáng, trưa, tối hoặc phụ và ngày. Khi chưa biết lượng ăn, để <b>Chưa xác nhận</b>.','Bấm biểu tượng <b>máy ảnh</b> trong ô chat. Thêm ảnh trước bữa, sau đó ảnh sau bữa nếu có. Tối đa 4 ảnh mỗi lần gửi.','Nhập chú thích, ví dụ “Ảnh 1 trước bữa, ảnh 2 sau bữa. Hôm nay tôi ăn không ngon.” Bấm gửi.','Đọc nhận xét. Kiểm tra AI nhận đúng món; chỉ một ảnh thì không đủ biết bạn đã ăn bao nhiêu.','Chọn mức ăn thực tế: hết, ¾, ½, ¼ hoặc không ăn. Nếu đã có nhật ký, bấm <b>Cập nhật mức ăn</b>.','Xem biểu đồ 7 ngày. Số liệu dựa trên mức ăn bạn xác nhận, không phải lượng calo hoặc tỷ lệ đủ dinh dưỡng.'])
guide += [box('Ảnh nên rõ, cùng góc và cùng bát/đĩa khi chụp trước và sau. Nếu ảnh là tài liệu hoặc không phải thức ăn, AI cần nói rõ thay vì tự đoán khẩu phần.'),Spacer(1,11),table(['Vấn đề','Cách xử lý'],[('Ảnh iPhone không được nhận','Chọn JPEG/PNG/WebP hoặc xuất ảnh sang JPEG; ảnh HEIC chưa được hỗ trợ trực tiếp.'),('Chưa thấy ảnh trong lịch sử','Chờ gửi xong; tải lại và mở đúng cuộc trò chuyện. Nếu lỗi mạng, bản nháp có thể vẫn còn.'),('Mức ăn AI ước lượng chưa đúng','Dùng mức ăn bạn biết thực tế và xác nhận lại. Không dùng ước lượng ảnh để tự chẩn đoán bệnh.')],[150,CW-150])]

newpage(guide,'5 Đọc đơn thuốc và phiếu xét nghiệm')
guide += steps(['Mở <b>Thuốc &amp; xét nghiệm</b>.','Bấm biểu tượng máy ảnh để thêm ảnh rõ. Đơn thuốc cần đủ tên, hàm lượng và hướng dẫn uống; xét nghiệm cần số, đơn vị và khoảng tham chiếu.','Nhập câu hỏi và thông tin cần thiết như tuổi, bệnh nền, dị ứng, các thuốc đang dùng. Nếu chỉ có tên thuốc, có thể gõ text.','Bấm gửi và chờ AI đọc, tra cứu nguồn. App có thể cần lâu hơn chat thường vì có bước research.','Kiểm tra lại phần AI đọc được: đúng tên thuốc, liều, chỉ số và đơn vị chưa. Chụp lại phần mờ thay vì để AI đoán.','Mở các liên kết nguồn ở dưới câu trả lời. Trao đổi kết quả với bác sĩ hoặc dược sĩ trước khi thay đổi điều trị.'])
guide += [sub('Mẫu câu hỏi dễ dùng'),box('“Tôi đang dùng các thuốc trong hai ảnh. Hãy liệt kê tên/hoạt chất bạn đọc được, chỉ rõ phần chưa rõ, tra tương tác và dẫn nguồn. Tôi 70 tuổi, có bệnh nền ...”'),Spacer(1,8),box('“Giải thích phiếu xét nghiệm này bằng ngôn ngữ dễ hiểu, giữ đúng đơn vị và so với khoảng tham chiếu trên phiếu. Không kết luận bệnh chỉ từ một chỉ số.”'),Spacer(1,8),p('Trong phiên test trực tiếp, câu hỏi aspirin và warfarin đã trả nguồn MedlinePlus. Đây là ví dụ đường research hoạt động; không coi đó là đơn thuốc áp dụng cho bạn. Không tự tăng/giảm liều hoặc ngừng thuốc theo chat.','SmallVN')]

newpage(guide,'6 Tâm sự và trò chơi trí nhớ')
guide += steps(['Mở <b>Bạn đồng hành</b>. Có thể gõ trực tiếp hoặc chọn câu gợi ý dưới khung chat.','Kể điều bạn muốn chia sẻ. Ví dụ “Hôm nay tôi hơi buồn, hãy nghe tôi kể một chút.”','Muốn luyện trí nhớ, nhắn “Cùng chơi nhớ ba từ đơn giản”. Trả lời từng lượt, không cần vội.','Muốn câu trả lời dễ đọc hơn, nói “Trả lời ngắn, từng ý một” và bấm <b>Aa</b> trên đầu trang để đổi cỡ chữ.','Bấm <b>Bắt đầu mới</b> khi muốn tách một câu chuyện khác. Mở lại câu chuyện cũ trong Lịch sử nếu muốn tiếp tục đúng ngữ cảnh.'])
guide += [sub('Chia sẻ hay riêng tư'),p('Mục đồng hành mặc định riêng tư, kể cả bản ghi âm. Ô “Chia sẻ với người quản lý gia đình” cho biết cuộc trò chuyện có được người quản lý xem hay không. Bạn có thể bật hoặc tắt cho từng cuộc trò chuyện.'),box('Trò chơi hội thoại giúp tương tác và luyện nhớ đơn giản. App không chấm điểm chẩn đoán Alzheimer, Parkinson hay suy giảm nhận thức. Nếu có thay đổi sức khỏe đáng lo, hãy trao đổi với người thân và cơ sở y tế.'),Spacer(1,15),sub('Khi không biết bắt đầu từ đâu'),table(['Mong muốn','Câu có thể gửi'],[('Có người lắng nghe','“Tôi muốn tâm sự một chút, bạn hỏi từng câu thôi nhé.”'),('Nhớ từ','“Cho tôi ba từ dễ nhớ, lát nữa hỏi lại.”'),('Trao đổi về ho','“Tôi ho 3 ngày, có/không sốt, có/không khó thở. Tôi cần theo dõi gì?”')],[130,CW-130])]

newpage(guide,'7 Gọi AI và ghi tiếng ho')
guide += [box('<b>Trạng thái hiện tại:</b> trên website đã test, Voice báo <b>tts_key_required</b>. Chủ hệ thống cần thêm khóa TTS hoặc khóa Voice Chat phù hợp. Khi chưa cấu hình xong, dùng chat văn bản; không phải lỗi do bạn nhập mã gia đình sai.',bg=AMBER),Spacer(1,10),sub('Khi dịch vụ Voice đã được cấp quyền')]
guide += steps(['Trong Bạn đồng hành, mở tab <b>Gọi AI &amp; tiếng ho</b> trên điện thoại, hoặc bảng bên trái trên máy tính.','Chọn giọng AI có trong danh sách. Tích đồng ý ghi và lưu giọng nói, rồi bấm <b>Bắt đầu trò chuyện</b>.','Cho phép dùng micro khi trình duyệt hỏi. Nói rõ trong môi trường yên tĩnh. AI có thể trả cả giọng và chat.','Dùng <b>Tắt mic</b>, <b>Ngắt lời AI</b> hoặc <b>Bật âm thanh</b> khi cần. Điện thoại có thanh kết thúc cuộc gọi.','Bấm <b>Kết thúc</b>, đợi lưu xong trước khi đóng app. Mở Lịch sử để nghe/tải bản ghi đã lưu.'])
guide += [sub('Ghi tiếng ho riêng')]
guide += steps(['Bấm <b>Ghi tiếng ho</b> trong cùng bảng, sau khi đã đồng ý lưu âm thanh.','Ghi đoạn âm thanh rõ; bấm <b>Đã ghi xong · Nhận xét</b>. App tự yêu cầu nhận xét khi hết khoảng 20 giây.','Nếu app nói chưa ghi nhận được lượt âm thanh, không coi đó là kết quả bình thường hay bất thường; bản ghi có thể được lưu nhưng AI chưa thể nhận xét.'])
guide += [p('Tính năng này chưa được kiểm chứng để chẩn đoán bệnh. Khó thở nặng, đau ngực, tím tái hoặc ho ra máu nhiều: gọi 115 hoặc đến cơ sở cấp cứu.','SmallVN')]

newpage(guide,'8 Lịch sử bản ghi và quyền chia sẻ')
guide += steps(['Chọn <b>Lịch sử</b>. Lọc theo Bữa ăn, Trò chuyện &amp; giọng nói hoặc Thuốc &amp; xét nghiệm.','Chủ/người quản lý dùng ô <b>Thành viên</b> để tìm thông tin được người đó chia sẻ. Thành viên thường xem lịch sử của mình.','Bấm một mục để mở lại chat và ảnh. Với audio đã lưu, bấm nút phát trong khung bản ghi hoặc <b>Tải bản ghi</b>.','Muốn đổi quyền xem, mở cuộc trò chuyện của chính mình rồi bật/tắt <b>Chia sẻ với người quản lý gia đình</b>.','Muốn xóa, bấm biểu tượng <b>thùng rác</b> trong cuộc trò chuyện của mình và xác nhận. Ảnh và audio gắn với cuộc trò chuyện cũng bị xóa.'])
guide += [table(['Điều cần nhớ','Ý nghĩa'],[('Bắt đầu mới không phải xóa','Nó tạo một cuộc trò chuyện khác. Cuộc trước vẫn nằm trong Lịch sử.'),('Chỉ đọc khi xem người thân','Bạn không sửa/xóa nội dung thay người đó. Bấm Bắt đầu mới để dùng hồ sơ của mình.'),('Không tắt tab ngay khi ghi âm','Chờ thông báo phiên kết thúc/lưu xong. Phần chưa gửi lên có thể mất nếu đóng đột ngột.'),('Hồ sơ ẩn danh không có mật khẩu','Đăng xuất hoặc đổi máy có thể tạo hồ sơ khác. Không tự lấy lại lịch sử bằng cách gõ cùng tên.')],[165,CW-165]),Spacer(1,10),box('Nếu dịch vụ đang chạy trên Render Free với ổ lưu tạm, dữ liệu có thể mất sau restart/deploy dù bạn vẫn giữ cookie trên điện thoại. Cài PWA không giải quyết vấn đề lưu trữ máy chủ; cần chủ hệ thống thiết lập lưu trữ bền vững.')]

newpage(guide,'9 Cài ứng dụng và xử lý tình huống thường gặp')
guide += [table(['Thiết bị','Các bước cài từ trình duyệt'],[('Android','Mở bằng Chrome → menu ba chấm → Cài đặt ứng dụng hoặc Thêm vào màn hình chính → xác nhận.'),('iPhone hoặc iPad','Mở bằng Safari → Chia sẻ → Thêm vào Màn hình chính → Thêm.'),('Máy tính','Mở bằng Chrome/Edge → biểu tượng cài app trên thanh địa chỉ hoặc menu → Cài ứng dụng.')],[125,CW-125]),p('Nếu chưa thấy nút cài, dùng website bình thường hoặc bấm “Cài ứng dụng” trong giao diện để xem hướng dẫn. Cài đặt không yêu cầu tải APK. Tên menu có thể khác theo phiên bản trình duyệt.','SmallVN'),sub('Gặp lỗi thì làm gì'),table(['Hiện tượng','Cách xử lý'],[('Mã gia đình sai/đã đổi','Xin mã mới từ chủ gia đình. Bấm Nhập mã khác, không dùng mã trong ảnh minh họa.'),('Email đã được đăng ký','Chọn Đăng nhập. Không tạo gia đình mới ở màn Đăng ký.'),('Không nghe được Voice','Kiểm tra lỗi cấu hình trước; nếu đã có dịch vụ, cho phép mic/loa và bấm Bật âm thanh.'),('Mất mạng hoặc gửi thất bại','Kết nối lại, kiểm tra bản nháp và thử gửi. Vỏ app offline không có nghĩa AI hoạt động offline.'),('Không thấy lịch sử cũ','Kiểm tra đúng tài khoản/hồ sơ và thiết bị; nếu mới deploy/restart, hỏi chủ hệ thống về ổ lưu dữ liệu.'),('Web lên hơi chậm','Chờ tải lại nếu server vừa khởi động; không bấm đăng ký/gửi liên tục.')],[150,CW-150]),Spacer(1,10),box('<b>Thử nhanh đúng luồng:</b> đăng ký → vào app → tạo gia đình → sao chép mã → mở trình duyệt khác → nhập mã → tên hoặc vai trò → Enter → bắt đầu chat. Không có bước chờ chủ duyệt.')]

build('BAO_CAO_CONG_NGHE_AN_NHIEN.pdf',report,'Báo cáo công nghệ')
build('HUONG_DAN_SU_DUNG_AN_NHIEN.pdf',guide,'Hướng dẫn sử dụng')
print('Created',OUT/'BAO_CAO_CONG_NGHE_AN_NHIEN.pdf')
print('Created',OUT/'HUONG_DAN_SU_DUNG_AN_NHIEN.pdf')
