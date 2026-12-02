"""Vietnamese illustrated flow reference for the current An Nhien implementation."""
from pathlib import Path
import math, json
from PIL import Image, ImageDraw, ImageFont
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output'/'word';OUT.mkdir(parents=True,exist_ok=True)
WORK=ROOT/'artifacts'/'flow-word';WORK.mkdir(parents=True,exist_ok=True)
FONT=Path('C:/Windows/Fonts/arial.ttf');BOLD=Path('C:/Windows/Fonts/arialbd.ttf')
W,H=1480,780
INK='#263c39';LINE='#526f68'
COLORS={'input':('#e7f2fc','#5189ae'),'process':('#ffffff','#538676'),'decision':('#fff3d5','#b78b38'),'store':('#e4f2e9','#4e8c6d'),'output':('#f0e9fa','#9277b2'),'error':('#fce9e7','#bd6b65'),'future':('#f0f1f2','#8b9296')}

def font(size=29,bold=False):return ImageFont.truetype(str(BOLD if bold else FONT),size)
def wrap(draw,text,f,maxwidth):
 lines=[]
 for part in text.split('\n'):
  line=''
  for word in part.split():
   test=(line+' '+word).strip()
   if draw.textlength(test,font=f)>maxwidth and line:lines.append(line);line=word
   else:line=test
  lines.append(line)
 return lines

def diagram(name,nodes,edges):
 im=Image.new('RGB',(W,H),'white');d=ImageDraw.Draw(im)
 boxes={};edge_labels=[]
 for key,col,row,kind,text in nodes:
  x=40+520*col;y=20+280*row;boxes[key]=(x,y,x+360,y+160,kind,text)
 for edge in edges:
  a,b,*extra=edge;label=extra[0] if extra else '';x1,y1,x2,y2,_,_=boxes[a];u1,v1,u2,v2,_,_=boxes[b];cx=(x1+x2)/2;cy=(y1+y2)/2;dx=(u1+u2)/2;dy=(v1+v2)/2
  if abs(cy-dy)<5:
   pts=[(x2,cy),(u1,dy)] if dx>cx else [(x1,cy),(u2,dy)]
  elif abs(cx-dx)<5:
   pts=[(cx,y2),(dx,v1)] if dy>cy else [(cx,y1),(dx,v2)]
  elif dy>cy:
   mid=(y2+v1)/2;pts=[(cx,y2),(cx,mid),(dx,mid),(dx,v1)]
  else:
   mid=(y1+v2)/2;pts=[(cx,y1),(cx,mid),(dx,mid),(dx,v2)]
  d.line(pts,fill=LINE,width=4,joint='curve')
  ax,ay=pts[-2];bx,by=pts[-1];angle=math.atan2(by-ay,bx-ax);size=15
  d.polygon([(bx,by),(bx-size*math.cos(angle-.5),by-size*math.sin(angle-.5)),(bx-size*math.cos(angle+.5),by-size*math.sin(angle+.5))],fill=LINE)
  if label:
   if len(pts)==2:
    mx=(pts[0][0]+pts[1][0])/2;my=pts[0][1]+(pts[1][1]-pts[0][1])*.30 if abs(cx-dx)<5 else (pts[0][1]+pts[1][1])/2
    tx=mx+15 if abs(cx-dx)<5 else mx-d.textlength(label,font=font(25))/2;ty=my-19 if abs(cx-dx)>5 else my-14
   else:tx=(cx+dx)/2-d.textlength(label,font=font(25))/2;ty=pts[1][1]-34
   if len(pts)==2 and abs(cy-dy)<5:
    label_lines=wrap(d,label,font(25),140);tx=mx;ty=my-len(label_lines)*29-9
    edge_labels.append((tx,ty,label_lines,True))
   else:edge_labels.append((tx,ty,[label],False))
 for tx,ty,label_lines,centered in edge_labels:
  for j,label in enumerate(label_lines):
   lx=tx-d.textlength(label,font=font(25))/2 if centered else tx;ly=ty+j*29
   bb=d.textbbox((lx,ly),label,font=font(25));d.rectangle((bb[0]-5,bb[1]-3,bb[2]+5,bb[3]+3),fill='white');d.text((lx,ly),label,font=font(25),fill=INK)
 for key,(x,y,xx,yy,kind,text) in boxes.items():
  fill,stroke=COLORS[kind]
  if kind=='decision':
   d.polygon([((x+xx)/2,y),(xx,(y+yy)/2),((x+xx)/2,yy),(x,(y+yy)/2)],fill=fill,outline=stroke,width=3)
  elif kind=='input':
   d.polygon([(x+23,y),(xx,y),(xx-23,yy),(x,yy)],fill=fill,outline=stroke,width=3)
  elif kind=='store':
   d.rounded_rectangle((x,y+17,xx,yy-10),radius=18,fill=fill,outline=stroke,width=3);d.ellipse((x,yy-38,xx,yy),fill=fill,outline=stroke,width=3);d.rectangle((x+3,y+30,xx-3,yy-20),fill=fill);d.ellipse((x,y,xx,y+38),fill=fill,outline=stroke,width=3)
  else:
   d.rounded_rectangle((x,y,xx,yy),radius=22 if kind=='output' else 12,fill=fill,outline=stroke,width=3)
   if kind=='future':
    for sx in range(int(x+12),int(xx-10),24):d.line((sx,y,sx+11,y),fill='white',width=5);d.line((sx,yy,sx+11,yy),fill='white',width=5)
  f=font(28 if kind=='decision' else 27 if kind=='store' else 30);limit=220 if kind=='decision' else 310
  lines=wrap(d,text,f,limit)
  while len(lines)*(f.size+5)>132 and f.size>24:f=font(f.size-1);lines=wrap(d,text,f,limit)
  lineh=f.size+5;top=(y+yy)/2+(15 if kind=='store' else 0)-lenh(lines,lineh)/2-3
  for i,line in enumerate(lines):d.text(((x+xx)/2-d.textlength(line,font=f)/2,top+i*lineh),line,font=f,fill=INK)
 path=WORK/(name+'.png');im.save(path);return path
def lenh(lines,lineh):return len(lines)*lineh

def n(key,col,row,kind,text):return(key,col,row,kind,text)

PAGES=[
dict(title='Tài khoản đăng ký và đăng nhập',goal='Tạo danh tính trước khi tạo gia đình. Một tài khoản có thể vào ứng dụng khi chưa có phòng gia đình.',status='Đã triển khai trong mã nguồn',
nodes=[n('a',0,0,'input','Tên và email\nMật khẩu từ 8 ký tự'),n('b',1,0,'process','Đăng ký hoặc\nđăng nhập'),n('c',2,0,'decision','Thông tin\nhợp lệ không'),n('d',1,1,'error','Báo lỗi rõ ràng\nKhông tạo phiên'),n('e',2,1,'store','Tài khoản xác thực\nMật khẩu băm scrypt'),n('f',2,2,'process','Tạo cookie phiên\nHttpOnly và SameSite'),n('g',1,2,'output','Vào ứng dụng\nChưa tự tạo gia đình'),n('h',0,2,'output','Mở mục Gia đình\nTạo hoặc tham gia')],
edges=[('a','b'),('b','c'),('c','d','Không'),('c','e','Có'),('e','f'),('f','g'),('g','h')],
inputs='Đăng ký: tên, email, mật khẩu 8–128 ký tự. Đăng nhập: email và mật khẩu.',outputs='Tài khoản và phiên đăng nhập; gia đình vẫn trống cho đến khi người dùng chủ động tạo hoặc tham gia.',
steps=['Máy chủ kiểm tra định dạng email, độ dài và trùng tài khoản. Khi đăng nhập, máy chủ đối chiếu mật khẩu băm; không lưu mật khẩu dạng đọc được.','Sau khi xác thực, trình duyệt giữ cookie phiên. Đăng ký không đồng thời tạo phòng gia đình; các chức năng chăm sóc cần tham gia gia đình trước.','Ví dụ: Linh đăng ký xong vào trang chủ, chọn Gia đình, đặt tên “Nhà mình” rồi mới nhận mã mời.'],note='Đăng xuất thu hồi phiên hiện tại. Khách vào bằng mã gia đình không bắt buộc có email.',source='family.mjs · /api/register · /api/login · /api/auth'),

dict(title='Gia đình mã mời và quyền quản lý',goal='Người tạo phòng là chủ gia đình. Người thân dùng mã để tạo hồ sơ và vào ngay, không chờ duyệt.',status='Đã triển khai trong mã nguồn',
nodes=[n('a',0,0,'input','Tài khoản đã đăng nhập\nTên gia đình'),n('b',1,0,'process','Tạo gia đình\nở bên trong app'),n('c',2,0,'output','Chủ gia đình\nNhận mã mời 10 ký tự'),n('d',2,1,'input','Người thân nhập mã\nở màn hình đầu'),n('e',1,1,'decision','Mã còn\nhợp lệ không'),n('f',0,1,'error','Mã sai hoặc đã đổi\nYêu cầu nhập lại'),n('g',1,2,'input','Nhập tên hoặc vai trò\nVí dụ Mẹ hoặc Bố'),n('h',2,2,'store','Tạo hồ sơ thành viên\nTham gia ngay')],edges=[('a','b'),('b','c'),('c','d','Chia sẻ mã'),('d','e'),('e','f','Không'),('e','g','Có'),('g','h')],
inputs='Tạo phòng: tài khoản đã đăng nhập và tên gia đình. Tham gia: mã, tên hoặc vai trò trong nhà.',outputs='Chủ phòng có quyền owner; người vào bằng mã có quyền member và phiên được ghi nhớ trên thiết bị.',
steps=['Vai trò trong nhà như Bố, Mẹ, Con chỉ là thông tin mô tả, không tự cấp quyền quản lý.','Chủ phòng có thể giao hoặc gỡ quyền admin, đổi mã mời và quản lý thành viên. Admin xem dữ liệu được chia sẻ và có phạm vi quản lý hạn chế hơn chủ phòng.','Ví dụ: nhập vai trò “Bố” không biến hồ sơ đó thành admin. Muốn làm admin, chủ phòng phải chủ động cấp quyền.'],note='Hồ sơ khách chưa gắn email được nhớ trên thiết bị; đổi máy hoặc đăng xuất có thể cần vào lại bằng mã và tạo hồ sơ mới.',source='family.mjs · /api/family · /api/join/preview · /api/join'),

dict(title='Chọn ảnh chụp ảnh và gửi cho AI',goal='Mọi khung chat có cùng menu hai lựa chọn. Ảnh trong máy được xem lại; ảnh chụp được gửi sau khi người dùng xác nhận chụp.',status='Đã triển khai trong mã nguồn · chưa kiểm tra camera vật lý',
nodes=[n('a',0,0,'input','Bấm biểu tượng\ncamera trong chat'),n('b',1,0,'decision','Chọn nguồn\nảnh nào'),n('c',2,0,'input','Mở camera\nChụp và xác nhận'),n('d',1,1,'process','Chọn ảnh trong máy\nKiểm tra và giảm mẫu'),n('e',2,1,'process','Kiểm tra ảnh\nGiảm kích thước'),n('f',0,1,'output','Xem trước ảnh\nThêm lời nhắn'),n('g',0,2,'process','Người dùng bấm Gửi'),n('h',1,2,'process','Máy chủ xác thực\nLưu ảnh và gọi AI'),n('i',2,2,'error','Ảnh lỗi hoặc hủy chụp\nKhông tự gửi')],
edges=[('a','b'),('b','c','Camera'),('b','d','Trong máy'),('d','f'),('f','g'),('g','h'),('c','e'),('e','h','Tự gửi'),('e','i','Ảnh lỗi')],
inputs='Ảnh JPEG, PNG hoặc WebP; tối đa 4 ảnh/lượt, mỗi ảnh chọn ban đầu tối đa 20 MB.',outputs='Ảnh được chuyển sang JPEG, cạnh dài tối đa 1.800 px; gửi kèm lời nhắn và gắn vào cuộc trò chuyện.',
steps=['Trình duyệt xử lý ảnh trước khi gửi để giảm dung lượng. Máy chủ kiểm tra phiên, quyền sở hữu hội thoại và dữ liệu đầu vào lần nữa.','Ảnh trong máy: người dùng được xem trước, bỏ ảnh hoặc thêm chữ rồi gửi. Camera: sau khi xác nhận ảnh, app gửi luôn cùng lời nhắn/ảnh đang đính kèm.','Nếu gửi lỗi, ảnh và bản nháp còn để thử lại. Máy tính hoặc trình duyệt không hỗ trợ capture có thể mở bộ chọn tệp thay cho camera.'],note='Hủy chụp không gửi nội dung. Không tự mở camera khi vừa vào ứng dụng; ảnh lỗi được báo để người dùng chọn lại.',source='public/app.js · prepareImage · attachSelectedImages · /api/chat'),

dict(title='Theo dõi ăn uống và lượng ăn',goal='AI trao đổi về món ăn từ ảnh; tỷ lệ khẩu phần do thành viên xác nhận mới được dùng làm số liệu theo dõi.',status='Đã triển khai trong mã nguồn',
nodes=[n('a',0,0,'input','Ảnh trước và sau bữa\nNgày và tên bữa'),n('b',1,0,'process','Tạo nhật ký bữa ăn\nLưu ảnh và lời nhắn'),n('c',2,0,'process','AI đọc ảnh\nMô tả món và cân đối'),n('d',2,1,'output','Chat phản hồi\nĐọc thành tiếng'),n('e',1,1,'input','Thành viên xác nhận\n0 25 50 75 100 phần trăm'),n('f',0,1,'store','Lưu tỷ lệ khẩu phần\nChưa xác nhận để trống'),n('g',0,2,'process','Tính trung bình ngày\nChỉ lấy bữa xác nhận'),n('h',1,2,'output','Biểu đồ ăn uống\nBảng bữa ăn gốc'),n('i',2,2,'output','Admin xem khi\nhội thoại được chia sẻ')],edges=[('a','b'),('b','c'),('c','d'),('d','e'),('e','f'),('f','g'),('g','h'),('h','i')],
inputs='Ảnh theo thứ tự trước bữa rồi sau bữa nếu có; nội dung trao đổi; ngày, tên bữa và mức ăn.',outputs='Nhận xét bằng text và giọng đọc; nhật ký bữa ăn; biểu đồ tỷ lệ khẩu phần đã xác nhận.',
steps=['AI không tự coi ước lượng từ ảnh là số liệu chính xác. Một ảnh không đủ để kết luận đã ăn bao nhiêu; người dùng cần xác nhận mức ăn.','Tỷ lệ ngày = tổng tỷ lệ các bữa đã xác nhận / số bữa đã xác nhận. Hai bữa 25% và 75% cho trung bình 50%; bữa chưa xác nhận không tính như 0%.','Admin mở bản gốc để xem ảnh, lời nhắn và cách thành viên ghi nhận. Không suy ra bệnh hay lượng calo chính xác chỉ từ hình bữa ăn.'],note='Ảnh và chat được lưu riêng với số liệu khẩu phần. Sửa mức ăn làm thay đổi biểu đồ khi tải lại báo cáo.',source='server.mjs · /api/chat · /api/meals/:id · public/app.js · health.mjs'),

dict(title='Tâm sự bằng chữ và luyện trí nhớ',goal='AI lắng nghe qua hội thoại, phản hồi ngắn bằng tiếng Việt và có thể hướng dẫn trò chơi trí nhớ theo yêu cầu.',status='Đã triển khai chat · không tự chấm điểm tâm lý từ nội dung',
nodes=[n('a',0,0,'input','Người dùng viết\nhoặc gửi ảnh trong chat'),n('b',1,0,'process','Lưu lời nhắn\nLấy ngữ cảnh hội thoại'),n('c',2,0,'process','SkyTruong Responses\nModel chat của dự án'),n('d',2,1,'process','Lắng nghe và hỏi lại\nHoặc hướng dẫn nhớ từ'),n('e',1,1,'output','Phản hồi bằng chữ\nGiọng thiết bị đọc lại'),n('f',0,1,'store','Lưu hội thoại\nMặc định riêng tư'),n('g',0,2,'decision','Bật chia sẻ\nhội thoại không'),n('h',1,2,'output','Admin được xem\nkhi người tạo chia sẻ'),n('i',2,2,'output','Điểm tâm trạng\nđược tự nhập riêng')],edges=[('a','b'),('b','c'),('c','d'),('d','e'),('e','f'),('f','g'),('g','h','Có')],
inputs='Chia sẻ bằng chữ hoặc ảnh; yêu cầu tâm sự, luyện nhớ từ hoặc hỏi thông tin sức khỏe.',outputs='Phản hồi AI bằng text; giọng đọc thiết bị; lịch sử hội thoại. Trò chơi được dẫn dắt bằng chat.',
steps=['Máy chủ gửi lịch sử ngắn và chỉ dẫn giao tiếp phù hợp. AI lắng nghe, hỏi một câu mỗi lượt và không tự nhận là bác sĩ.','Ví dụ: người dùng xin chơi nhớ từ, AI đưa các từ rồi hỏi lại theo lượt. Hiện chưa có bài kiểm tra nhận thức chuẩn hóa hoặc điểm tiến bộ được tính tự động.','Nội dung “mình buồn” trong chat chưa tự trở thành điểm tâm trạng trên biểu đồ. Thành viên cần tự cập nhật điểm 1–5 ở form sức khỏe.'],note='Text đơn thuần không cho phép nghe âm sắc hoặc tiếng ho; không chẩn đoán Alzheimer, Parkinson hay nguy cơ đột quỵ từ hội thoại.',source='server.mjs · prompts.companion · /api/chat · public/read-aloud.js'),

dict(title='Voice Realtime nhận nói và trả lời',goal='Micro được mở sau khi người dùng đồng ý. Máy chủ giữ API key và chuyển tiếp âm thanh giữa trình duyệt với SkyTruong.',status='Đã sửa tích hợp · Voice thật hiện bị SkyTruong từ chối 403 scope_denied',
nodes=[n('a',0,0,'input','Chọn mic\nĐồng ý ghi và lưu'),n('b',1,0,'process','Xin vé dùng một lần\nRàng buộc phiên và phòng'),n('c',2,0,'decision','WebSocket\nđược cho phép'),n('d',1,1,'error','403 scope_denied\nBáo lỗi và đóng mic'),n('e',2,1,'process','Thu mic và chốt câu\nPCM16 mono 24 kHz'),n('f',2,2,'process','Realtime 2.1\nHiểu và tạo giọng marin'),n('g',1,2,'output','Transcript và PCM 24 kHz\nHiển thị chữ và phát loa'),n('h',0,2,'store','Lưu lời nói và WAV AI\nPhát lại trong lịch sử')],edges=[('a','b'),('b','c'),('c','d','Không'),('c','e','Có'),('e','f'),('f','g'),('g','h')],
inputs='Micro của thành viên tạo hội thoại; chọn giọng marin; đồng ý lưu audio. Dùng khóa API ở backend.',outputs='Khi được cấp quyền: transcript, phản hồi chữ và giọng AI, bản ghi để phát lại. Hiện đường thật dừng ở lỗi 403.',
steps=['Trình duyệt nhận vé 60 giây dùng một lần rồi nối WebSocket cùng website. Backend nối tới api.skytruong.com bằng Authorization Bearer; khóa không gửi ra trình duyệt.','AudioWorklet giảm mẫu từ 48 xuống 24 kHz. Trình duyệt dùng ngưỡng năng lượng và khoảng im lặng để chốt câu; server VAD tắt. Đầu ra cũng 24 kHz, được lưu WAV đúng tốc độ.','Cuộc gọi tối đa 5 phút, một phiên/thành viên. Có tắt mic, ngắt lời, bật âm thanh và kết thúc. Phiên/quyền được kiểm tra lại trong lúc nối.'],note='Đã kiểm tra luồng mô phỏng và WAV 24 kHz. Thử endpoint thật bằng khóa hiện tại nhận 403; chưa chứng minh micro và loa thật hoạt động.',source='realtime.mjs · public/skytruong-voice-client.js · public/audio-capture.js'),

dict(title='Ghi tiếng ho và nhận xét thận trọng',goal='Ghi một đoạn âm thanh riêng, giữ bản ghi và chỉ yêu cầu AI nhận xét khi đã có đoạn âm thanh được chốt.',status='Đã có luồng và kiểm thử mô phỏng · còn phụ thuộc quyền Voice thật',
nodes=[n('a',0,0,'input','Đồng ý lưu âm thanh\nChọn Ghi tiếng ho'),n('b',1,0,'process','Thu riêng đoạn ho\nTối đa khoảng 20 giây'),n('c',2,0,'decision','Đã chốt được\nđoạn âm thanh'),n('d',1,1,'error','Chưa đủ dữ liệu\nKhông đưa nhận xét ho'),n('e',2,1,'input','Bấm Đã ghi xong\nHoặc hết thời gian'),n('f',2,2,'process','Realtime nghe âm thanh\nKhông chẩn đoán bệnh'),n('g',1,2,'output','Nhận xét có giới hạn\nHỏi triệu chứng liên quan'),n('h',0,2,'store','Lưu âm thanh gốc\nLưu phản hồi nếu có')],edges=[('a','b'),('b','c'),('c','d','Không'),('c','e','Có'),('e','f'),('f','g'),('g','h'),('d','h','Vẫn giữ bản ghi')],
inputs='Âm thanh ho thật từ mic, sự đồng ý ghi âm và câu hỏi/triệu chứng người dùng cung cấp.',outputs='Bản ghi; nếu đủ điều kiện thì có phản hồi AI bằng chữ và tiếng. Không có kết quả chẩn đoán đáng tin chỉ từ tiếng ho.',
steps=['Không bật tự trả lời cho mỗi đoạn ho. Người dùng chủ động xác nhận để yêu cầu nhận xét; hết khoảng 20 giây app cũng chạy bước kiểm tra này.','Nếu không chốt được đoạn âm thanh, app thông báo chưa đủ dữ liệu và giữ bản ghi. Không lấy một bản chép lời rồi giả là đã phân tích âm học.','Nếu có khó thở nặng, đau ngực, tím tái hoặc ho ra máu nhiều, nội dung hướng dẫn người dùng gọi 115 hoặc đến cấp cứu.'],note='Chưa có mô hình âm học ho được kiểm định, phân loại bệnh, theo dõi tần suất ho tự động hoặc giám sát nền. Voice 403 hiện chặn thử thực tế.',source='public/app.js · startVoice · cough-analyze · realtime.mjs'),

dict(title='Rà soát tương tác nhiều đơn thuốc',goal='AI đọc các ảnh và tên thuốc được cung cấp, tra cứu web rồi giải thích những tương tác cần kiểm tra lại với chuyên môn.',status='Đã triển khai luồng ảnh và tra cứu có nguồn',
nodes=[n('a',0,0,'input','Ảnh các đơn thuốc\nTên thuốc và liều dùng'),n('b',1,0,'process','Lưu ảnh và câu hỏi\nKiểm tra quyền truy cập'),n('c',2,0,'process','AI đọc tên và hàm lượng\nNêu chữ không rõ'),n('d',2,1,'process','Bắt buộc tra cứu web\nTìm thông tin liên quan'),n('e',1,1,'process','Tổng hợp tương tác\nVà mức chưa chắc chắn'),n('f',0,1,'output','Chat có liên kết nguồn\nĐọc phản hồi thành tiếng'),n('g',0,2,'store','Lưu ảnh và câu trả lời\nNguồn trích dẫn'),n('h',1,2,'input','Thành viên nhập riêng\nThuốc và lịch theo đơn'),n('i',2,2,'output','Bảng thuốc của admin\nKhi bản ghi được chia sẻ')],edges=[('a','b'),('b','c'),('c','d'),('d','e'),('e','f'),('f','g'),('g','h','Nếu muốn theo dõi'),('h','i')],
inputs='Ảnh rõ của các đơn đang dùng; tên, hàm lượng, liều; tuổi, bệnh nền và dị ứng nếu biết.',outputs='Giải thích bằng text, giọng đọc, liên kết nguồn và đề nghị xác minh. Không tự đổi thuốc hoặc kê đơn mới.',
steps=['Máy chủ dùng SkyTruong Responses với công cụ web_search và yêu cầu lượt tra cứu. Link được lấy từ trích dẫn URL của phản hồi, không tự dựng nguồn.','Tên thuốc hoặc liều mờ phải được nêu là chưa rõ. Người dùng kiểm tra lại với đơn gốc, dược sĩ hoặc bác sĩ trước khi hành động.','Nhật ký thuốc có cấu trúc hiện do thành viên nhập ở form sức khỏe. Chat phân tích đơn chưa tự tạo lịch uống, đánh dấu đã uống hoặc gửi nhắc thuốc.'],note='Tìm kiếm web và AI không bảo đảm phát hiện đầy đủ tương tác. Nếu chưa xác nhận được lượt tra cứu, app báo rõ để người dùng kiểm tra nguồn.',source='server.mjs · prompts.medicine · /api/chat · web_search · health.mjs'),

dict(title='Giải thích kết quả xét nghiệm',goal='Giữ đúng giá trị, đơn vị và khoảng tham chiếu trên phiếu; tách bước AI giải thích ảnh với bước lưu chỉ số để vẽ biểu đồ.',status='Đã triển khai giải thích ảnh · chỉ số biểu đồ được nhập và kiểm tra riêng',
nodes=[n('a',0,0,'input','Ảnh phiếu xét nghiệm\nCâu hỏi của người dùng'),n('b',1,0,'process','AI đọc tên chỉ số\nGiá trị đơn vị và khoảng'),n('c',2,0,'process','Tra cứu và giải thích\nNêu phần ảnh chưa rõ'),n('d',2,1,'output','Chat có nguồn\nGiọng đọc phản hồi'),n('e',1,1,'input','Người dùng đối chiếu\nNhập chỉ số vào form'),n('f',0,1,'decision','Giá trị và\nđơn vị hợp lệ'),n('g',0,2,'error','Báo trường sai\nChưa lưu chỉ số'),n('h',1,2,'store','Lưu kết quả có cấu trúc\nNgày và khoảng trên phiếu'),n('i',2,2,'output','Biểu đồ theo chỉ số\nTách riêng từng đơn vị')],edges=[('a','b'),('b','c'),('c','d'),('d','e'),('e','f'),('f','g','Không'),('f','h','Có'),('h','i')],
inputs='Ảnh phiếu; khi lưu biểu đồ cần ngày, tên chỉ số, số đo, đơn vị; có thể nhập cận dưới/cận trên trên phiếu.',outputs='Giải thích bằng chữ/giọng; khi thành viên nhập riêng thì có bản ghi và biểu đồ chỉ số.',
steps=['Ví dụ: Glucose 5,2 mmol/L phải được giữ cùng đơn vị và khoảng tham chiếu của phiếu. Không ghép với mg/dL vào cùng biểu đồ nếu chưa quy đổi có kiểm soát.','Phản hồi chat không tự đổ số đo vào biểu đồ. Thành viên đối chiếu ảnh và nhập lại để tránh lưu nhầm số hoặc đơn vị đọc từ ảnh mờ.','Biểu đồ nhóm theo tên chỉ số và đơn vị, mỗi người một chuỗi điểm; mỗi điểm hiện là trung bình các bản ghi cùng ngày. Bảng giữ từng giá trị gốc và khoảng tham chiếu.'],note='Khoảng tham chiếu có thể khác theo phòng xét nghiệm và đối tượng. Không tự áp một ngưỡng chung hoặc kết luận bệnh từ một chỉ số.',source='server.mjs · prompts.medicine · health.mjs · public/health.js'),

dict(title='Đọc thành tiếng phản hồi của mọi mục',goal='Người dùng vừa đọc text vừa có thể nghe phản hồi ở Tâm sự, Bữa ăn, phân tích ảnh và Y tế.',status='Đã triển khai Web Speech · chất lượng phụ thuộc giọng và trình duyệt',
nodes=[n('a',0,0,'input','AI trả phản hồi mới\nText được lưu lịch sử'),n('b',1,0,'decision','Tự đọc\nđang bật không'),n('c',2,0,'process','Làm sạch định dạng\nChia đoạn khoảng 200 ký tự'),n('d',1,1,'output','Chỉ hiển thị chữ\nVẫn có nút Đọc lại'),n('e',2,1,'process','Chọn giọng tiếng Việt\nWeb Speech phát tuần tự'),n('f',2,2,'decision','Thiết bị có\ncho phát tiếng'),n('g',0,1,'error','Báo chạm Đọc lại\nHoặc kiểm tra thiết bị'),n('h',0,2,'output','Nghe phản hồi\nCó Dừng đọc và đọc lại')],edges=[('a','b'),('b','c','Có'),('b','d','Không'),('c','e'),('e','f'),('f','g','Không'),('f','h','Có')],
inputs='Nội dung phản hồi AI vừa nhận, hoặc text của tin cũ khi người dùng bấm Đọc lại.',outputs='Âm thanh giọng thiết bị; text vẫn lưu. Không tạo thêm một câu trả lời AI chỉ để đọc lại.',
steps=['Tự đọc mặc định bật và ghi nhớ lựa chọn trên thiết bị. Nếu có giọng vi-VN thì ưu tiên; không cam kết mọi thiết bị đều có cùng giọng tiếng Việt.','Các đoạn được đọc tuần tự; có Dừng đọc. Chuyển trang, gửi câu mới, mở Voice, đăng xuất hoặc phát bản ghi sẽ dừng phần đọc đang chạy.','Không tự đọc lịch sử khi vừa mở app. Nếu trình duyệt chặn tự phát, nút Đọc lại tạo thao tác chủ động để người dùng thử phát tiếng.'],note='Đây là Web Speech, độc lập với SkyTruong Realtime. Text được lưu nhưng âm thanh Web Speech chưa được xuất thành tệp audio lưu trên máy chủ.',source='public/read-aloud.js · createReader · public/app.js · messageNode'),

dict(title='Thành viên tự cập nhật sức khỏe',goal='Tạo số liệu có cấu trúc để theo dõi thể chất và tinh thần, có lựa chọn chia sẻ rõ ràng cho mỗi bản ghi.',status='Đã triển khai trong mã nguồn',
nodes=[n('a',0,0,'input','Mở Gia đình\nCập nhật sức khỏe của tôi'),n('b',1,0,'input','Chọn loại và ngày\nNhập thông tin'),n('c',2,0,'decision','Dữ liệu\nhợp lệ không'),n('d',1,1,'error','Chỉ rõ trường sai\nKhông tạo bản ghi'),n('e',2,1,'process','Gắn ID thành viên\nLựa chọn chia sẻ'),n('f',2,2,'store','Lưu health_entries\nMặc định riêng tư'),n('g',1,2,'output','Xem bản ghi của tôi\nChỉ tự xóa bản ghi mình'),n('h',0,2,'output','Admin xem khi chia sẻ\nKhông sửa thay')],edges=[('a','b'),('b','c'),('c','d','Không'),('c','e','Có'),('e','f'),('f','g'),('g','h','Nếu đã chia sẻ')],
inputs='Tâm trạng 1–5; triệu chứng có tên và mức 1–3; thuốc kèm ghi chú; xét nghiệm có số đo, đơn vị và khoảng trên phiếu.',outputs='Bản ghi theo ngày có người tạo và cờ chia sẻ; lịch sử riêng và dữ liệu tổng quan cho admin khi được chia sẻ.',
steps=['Ngày không được ở tương lai. Tâm trạng phải là số nguyên 1–5; triệu chứng là 1–3. Xét nghiệm cần giá trị và đơn vị, cận dưới không lớn hơn cận trên.','Thành viên chỉ ghi cho hồ sơ hiện tại; máy chủ tự gắn family_id và member_id, không tin thông tin “người sở hữu” tự gửi từ trình duyệt.','Ví dụ: mẹ chọn tâm trạng 2/5, ghi “khó ngủ”, bật chia sẻ rồi lưu. Admin thấy bản ghi có ngày; nếu không bật chia sẻ, chỉ mẹ xem được.'],note='Các điểm 1–5 là tự đánh giá, không phải thang chẩn đoán trầm cảm hay điểm sàng lọc đã được kiểm định.',source='health.mjs · /api/health · /api/health/mine · public/health.js'),

dict(title='Admin xem biểu đồ và bảng sức khỏe',goal='Tổng hợp dữ liệu được phép xem theo từng thành viên và khoảng thời gian; mọi nhận xét cần có bản ghi đối chiếu.',status='Đã triển khai trang tổng quan ở mục Gia đình',
nodes=[n('a',0,0,'input','Admin chọn thành viên\nVà khoảng ngày'),n('b',1,0,'decision','Có quyền\nowner hoặc admin'),n('c',2,0,'process','Lọc cùng gia đình\nChỉ lấy dữ liệu được xem'),n('d',1,1,'error','Không có quyền\nAPI trả lỗi 403'),n('e',2,1,'store','Bữa ăn và health_entries\nHội thoại nguồn'),n('f',2,2,'process','Nhóm người và ngày\nTính số liệu minh bạch'),n('g',1,2,'output','Thẻ tổng quan\nBiểu đồ và bảng chi tiết'),n('h',0,2,'output','Mở bản gốc\nĐể hỏi thăm đúng căn cứ')],edges=[('a','b'),('b','c','Có'),('b','d','Không'),('c','e'),('e','f'),('f','g'),('g','h')],
inputs='Bộ lọc cả nhà/một người; 7 hoặc 30 ngày, hoặc khoảng tùy chọn tối đa 366 ngày.',outputs='Thẻ cập nhật từng người; biểu đồ ăn uống, tâm trạng, bản ghi triệu chứng, từng chỉ số xét nghiệm; bảng thuốc và nguồn.',
steps=['Chỉ lấy người còn hoạt động trong cùng gia đình. Admin xem bản ghi riêng của mình hoặc dữ liệu người khác đã chia sẻ; quyền được kiểm tra tại máy chủ.','Ăn uống/tâm trạng/xét nghiệm: trung bình các bản ghi cùng ngày, cùng người. Triệu chứng: đếm số bản ghi, không suy thành số lần ho thực tế. Ngày thiếu dữ liệu để trống.','Tâm trạng 1–2/5 hoặc triệu chứng 3/3 được đánh dấu để hỏi thăm, kèm ngày. Đây là quy tắc hiển thị hiện có, chưa phải thông báo đẩy hay chẩn đoán.'],note='Không gộp thành “điểm sức khỏe chung”. Không có dữ liệu không đồng nghĩa thành viên khỏe; cần xem ngày cập nhật và bản gốc.',source='health.mjs · /api/health/dashboard · public/health.js · docs/ADMIN_HEALTH.md'),

dict(title='Lịch sử bản ghi và quyền riêng tư',goal='Lưu ảnh, chat và âm thanh theo hội thoại; quyền xem đi theo chủ nội dung và lựa chọn chia sẻ.',status='Đã triển khai trong mã nguồn',
nodes=[n('a',0,0,'input','Mở Lịch sử\nLọc mục hoặc thành viên'),n('b',1,0,'process','Máy chủ kiểm tra\nPhiên và cùng gia đình'),n('c',2,0,'decision','Là chủ hoặc\nadmin được chia sẻ'),n('d',1,1,'error','Không trả nội dung\nKhông trả file trực tiếp'),n('e',2,1,'output','Xem text và ảnh\nNghe hoặc tải audio'),n('f',2,2,'decision','Có phải\nngười tạo nội dung'),n('g',1,2,'process','Xác nhận xóa hội thoại\nXóa dữ liệu và tệp'),n('h',0,2,'store','SQLite giữ metadata\nThư mục uploads giữ file')],edges=[('a','b'),('b','c'),('c','d','Không'),('c','e','Có'),('e','f'),('f','g','Có')],
inputs='ID hội thoại/tệp, cookie phiên; thao tác xem, phát, tải hoặc xóa.',outputs='Dòng thời gian chat, ảnh và audio đúng quyền; xóa hội thoại do chính người tạo xác nhận.',
steps=['Bữa ăn và hội thoại Y tế mặc định chia sẻ với người quản lý; hội thoại Tâm sự mặc định riêng tư. Có thể đổi chia sẻ theo từng hội thoại.','Audio gắn trong hội thoại tuân theo quyền của hội thoại đó. Bật chia sẻ Tâm sự đồng nghĩa admin có thể xem các bản ghi trong hội thoại được chia sẻ.','Chỉ chủ nội dung được sửa/xóa. Khi xóa hội thoại, máy chủ xóa các tệp liên quan và bản ghi trong cơ sở dữ liệu; admin chỉ xem không sửa thay.'],note='Bản ghi sức khỏe nhập qua form có cờ chia sẻ riêng, không tự kế thừa cờ của chat. Khi thu hồi thành viên, phiên không còn quyền truy cập gia đình.',source='family.mjs · visibleSql · server.mjs · requireThread · /api/files/:id'),

dict(title='Web cài thành ứng dụng và xử lý mạng',goal='Một mã nguồn phục vụ trình duyệt và PWA cài từ trình duyệt. Giao diện có thể được lưu đệm; các tác vụ AI vẫn cần mạng.',status='Đã có PWA · các thay đổi mới đang ở máy chưa deploy',
nodes=[n('a',0,0,'input','Mở website HTTPS\nHoặc biểu tượng PWA'),n('b',1,0,'process','Tải giao diện\nManifest và service worker'),n('c',2,0,'decision','Có kết nối\nInternet không'),n('d',1,1,'output','Mở giao diện đã cache\nChưa gọi AI hay API'),n('e',2,1,'process','Gọi API qua máy chủ\nXác thực và kiểm tra lỗi'),n('f',2,2,'store','SQLite và tệp upload\nCần nơi lưu bền vững'),n('g',1,2,'output','Hiển thị kết quả\nLưu trạng thái mới'),n('h',0,2,'error','Lỗi mạng hoặc provider\nGiữ nháp và cho thử lại')],edges=[('a','b'),('b','c'),('c','d','Không'),('c','e','Có'),('e','f'),('f','g'),('e','h','Nếu lỗi')],
inputs='Trình duyệt hỗ trợ PWA; mạng; micro/camera khi người dùng chủ động dùng tính năng tương ứng.',outputs='Web/PWA cùng giao diện; kết quả online; giao diện cache khi mất mạng và thông báo lỗi có thể thử lại.',
steps=['Android/Chrome có thể cài hoặc thêm vào màn hình chính; iPhone thường dùng Safari → Chia sẻ → Thêm vào Màn hình chính. Đây không phải gói APK/App Store độc lập.','Service worker lưu giao diện, icon và tài nguyên tĩnh. API và dữ liệu sức khỏe không được coi là đã hoạt động offline; không tạo phản hồi AI giả khi mất mạng.','Sau khi push và Render deploy bản mới, cần kiểm tra lại bản thật. Dữ liệu SQLite/uploads cần ổ lưu bền vững; không nên coi filesystem tạm là cơ chế sao lưu.'],note='Không nhúng API key vào JavaScript, ảnh, Word hoặc kho Git. Backend giữ khóa, API dùng phiên đăng nhập và kiểm tra nguồn yêu cầu.',source='public/manifest.webmanifest · public/sw.js · server.mjs · render.yaml'),

dict(title='Thông báo cho admin trong giai đoạn tiếp theo',goal='Minh họa hướng xử lý sẽ bàn tiếp. Hiện chỉ có dấu hiệu cần quan tâm trên dashboard, chưa có thông báo chủ động.',status='Phương án đề xuất chưa triển khai · toàn bộ khối xám là luồng dự kiến',
nodes=[n('a',0,0,'future','Có bản ghi sức khỏe\nMới hoặc được cập nhật'),n('b',1,0,'future','Kiểm tra chia sẻ\nVà quyền admin nhận'),n('c',2,0,'future','Áp dụng quy tắc\nĐã thống nhất sau'),n('d',2,1,'future','Chống trùng lặp\nKiểm tra độ mới dữ liệu'),n('e',1,1,'future','Tạo thông báo trong app\nChọn kênh gửi phù hợp'),n('f',0,1,'future','Admin mở thông báo\nXem ngày và căn cứ'),n('g',0,2,'future','Mở bản ghi gốc\nLiên hệ hỏi thăm'),n('h',1,2,'future','Đánh dấu đã xem\nLưu vết xử lý')],edges=[('a','b'),('b','c'),('c','d'),('d','e'),('e','f'),('f','g'),('g','h')],
inputs='Dự kiến lấy dữ liệu được phép chia sẻ, thời gian, người nhận và quy tắc thông báo sẽ chốt sau.',outputs='Dự kiến có thông báo dẫn về bản ghi gốc; chưa có thông báo đẩy, SMS hoặc email tự động trong bản hiện tại.',
steps=['Cần chốt khi nào gửi, ai nhận, mức độ ưu tiên, số lần nhắc và cách tránh gây lo lắng do dữ liệu ít hoặc cập nhật trùng.','Nội dung nên nêu sự kiện và căn cứ, ví dụ thành viên tự ghi nhận khó ngủ; không tự biến suy luận AI thành chẩn đoán y khoa.','Sau khi thống nhất mới lựa chọn thông báo trong app, Web Push hoặc kênh khác, rồi kiểm thử quyền riêng tư và việc thu hồi quyền người nhận.'],note='Tài liệu phản ánh mã nguồn tại máy ngày 02/12/2026. Kiểm thử mô phỏng không thay cho thử micro, loa, camera và toàn bộ bản deploy trên thiết bị thật.',source='Yêu cầu đã trao đổi · docs/ADMIN_HEALTH.md · docs/SKYTRUONG_REALTIME.md')
]

doc=Document();sec=doc.sections[0];sec.page_width=Inches(8.2677);sec.page_height=Inches(11.6929);sec.top_margin=Inches(.62);sec.bottom_margin=Inches(.62);sec.left_margin=Inches(.68);sec.right_margin=Inches(.68)
normal=doc.styles['Normal'];normal.font.name='Arial';normal.font.size=Pt(11);normal.font.color.rgb=RGBColor(0,0,0);normal.paragraph_format.line_spacing=1.12;normal.paragraph_format.space_after=Pt(6)
for name,size in [('Title',27),('Subtitle',12),('Heading 1',19),('Heading 2',12)]:
 st=doc.styles[name];st.font.name='Arial';st.font.size=Pt(size);st.font.color.rgb=RGBColor(0,0,0);st.paragraph_format.space_after=Pt(8);st.paragraph_format.space_before=Pt(0 if name=='Title' else 8)
 st._element.get_or_add_rPr().rFonts.set(qn('w:eastAsia'),'Arial')
for name in ['Caption']:
 doc.styles[name].font.name='Arial';doc.styles[name].font.size=Pt(9);doc.styles[name].font.color.rgb=RGBColor.from_string('52605C');doc.styles[name].paragraph_format.space_after=Pt(6)
for border in list(doc.styles.element.xpath('.//w:pBdr')):border.getparent().remove(border)
doc.core_properties.title='Sơ đồ nguyên lý xử lý ứng dụng An Nhiên';doc.core_properties.subject='Đầu vào xử lý đầu ra và lưu dữ liệu của từng chức năng';doc.core_properties.author='Dự án An Nhiên';doc.core_properties.keywords='An Nhiên sơ đồ nguyên lý chức năng gia đình sức khỏe Voice'
footer=sec.footer.paragraphs[0];footer.alignment=WD_ALIGN_PARAGRAPH.RIGHT
run=footer.add_run('An Nhiên   |   ');run.font.size=Pt(8);fld=OxmlElement('w:fldSimple');fld.set(qn('w:instr'),'PAGE');footer._p.append(fld)

def para(text,bold_lead=None,style=None):
 p=doc.add_paragraph(style=style)
 if bold_lead and text.startswith(bold_lead):p.add_run(bold_lead).bold=True;p.add_run(text[len(bold_lead):])
 else:p.add_run(text)
 return p
def io_table(inputs,outputs):
 t=doc.add_table(rows=0,cols=2);t.alignment=WD_TABLE_ALIGNMENT.CENTER;t.autofit=False;t.columns[0].width=Inches(1.05);t.columns[1].width=Inches(5.8)
 for label,txt in [('Đầu vào',inputs),('Đầu ra',outputs)]:
  cells=t.add_row().cells;cells[0].width=Inches(1.05);cells[1].width=Inches(5.8)
  for i,value in enumerate([label,txt]):
   cell=cells[i];cell.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER;p=cell.paragraphs[0];p.paragraph_format.space_after=Pt(4);p.paragraph_format.space_before=Pt(4);p.paragraph_format.line_spacing=1.06;r=p.add_run(value);r.font.size=Pt(10.3);r.bold=(i==0)
   pr=cell._tc.get_or_add_tcPr();borders=OxmlElement('w:tcBorders')
   for edge in ['top','left','bottom','right']:
    e=OxmlElement('w:'+edge);e.set(qn('w:val'),'single');e.set(qn('w:sz'),'5');e.set(qn('w:color'),'D9D9D9');borders.append(e)
   pr.append(borders);margin=OxmlElement('w:tcMar')
   for side in ['top','left','bottom','right']:
    item=OxmlElement('w:'+side);item.set(qn('w:w'),'95');item.set(qn('w:type'),'dxa');margin.append(item)
   pr.append(margin)
   if i==0:shade=OxmlElement('w:shd');shade.set(qn('w:fill'),'E7F0F7');pr.append(shade)
  trPr=t.rows[-1]._tr.get_or_add_trPr();trPr.append(OxmlElement('w:cantSplit'))
 doc.add_paragraph().paragraph_format.space_after=Pt(0)
 return t
def picture(path,alt):
 p=doc.add_paragraph();p.paragraph_format.space_after=Pt(2);p.paragraph_format.keep_with_next=True;r=p.add_run();shape=r.add_picture(str(path),width=Inches(6.85));shape._inline.docPr.set('descr',alt);return p

doc.add_heading('Sơ đồ nguyên lý xử lý\nứng dụng An Nhiên',0)
para('Đầu vào   Xử lý   Đầu ra   Lưu dữ liệu',style='Subtitle')
para('Tài liệu giải thích từng chức năng để người làm sản phẩm, người lập trình và người quản lý gia đình cùng hiểu cách hệ thống vận hành. Mỗi sơ đồ đi từ thao tác người dùng tới xử lý AI, kết quả và dữ liệu được lưu.')
para('Phạm vi ngày 02/12/2026: mô tả mã nguồn hiện có tại máy, gồm các thay đổi chưa push/deploy. Voice thật đang bị endpoint SkyTruong từ chối với 403 scope_denied; thông báo chủ động cho admin chưa triển khai.',bold_lead='Phạm vi ngày 02/12/2026:')
overview=diagram('00-overview',[n('a',0,0,'input','Người dùng\nWeb hoặc PWA'),n('b',1,0,'process','Máy chủ An Nhiên\nXác thực và phân quyền'),n('c',2,0,'process','SkyTruong AI\nText ảnh và Realtime'),n('d',2,1,'output','Phản hồi text và audio\nKhi được cấp quyền'),n('e',1,1,'store','Kho dữ liệu\nSQLite và uploads'),n('f',0,1,'output','Giao diện và dashboard\nDữ liệu đúng quyền'),n('g',0,2,'output','Giọng đọc thiết bị\nĐọc phản hồi text'),n('h',1,2,'store','Thông tin có cấu trúc\nBữa ăn và sức khỏe'),n('i',2,2,'store','Tệp ảnh và âm thanh\nGắn với hội thoại')],[('a','b'),('b','c'),('c','d'),('d','e'),('e','f'),('f','g'),('e','h'),('e','i')])
picture(overview,'Kiến trúc tổng quan từ người dùng tới máy chủ, SkyTruong và kho dữ liệu. Giọng đọc thiết bị độc lập với Voice Realtime.')
para('Hình 1  Tổng quan các thành phần và ranh giới xử lý',style='Caption')
doc.add_heading('Cách đọc các sơ đồ',2)
para('Xanh dương là đầu vào; khối trắng là xử lý; hình thoi vàng là điều kiện; khối xanh lá hình trụ là nơi lưu; tím là đầu ra; đỏ nhạt là lỗi. Khối xám nét đứt là chức năng dự kiến. Mũi tên cho biết thứ tự và có nhãn Có hoặc Không ở nhánh điều kiện.')
para('Lộ trình đọc: tài khoản và gia đình → ảnh → ăn uống → Tâm sự và Voice → thuốc và xét nghiệm → đọc phản hồi → dữ liệu sức khỏe và admin → lịch sử → PWA → thông báo dự kiến.',style=None)

for i,page in enumerate(PAGES,2):
 doc.add_page_break();doc.add_heading(f'{i-1:02d}  '+page['title'],1)
 para(page['goal']);p=para('Trạng thái: '+page['status']);p.runs[0].font.size=Pt(10);p.runs[0].italic=True
 path=diagram(f'{i-1:02d}-flow',page['nodes'],page['edges']);picture(path,page['goal']+' Các bước được giải thích ngay bên dưới.')
 para(f'Hình {i}  Luồng xử lý '+page['title'].lower(),style='Caption')
 io_table(page['inputs'],page['outputs'])
 doc.add_heading('Giải thích các bước và chú thích',2)
 for j,step in enumerate(page['steps'],1):
  p=doc.add_paragraph();p.add_run(str(j)+'. ').bold=True;p.add_run(step)
 para('Lưu ý: '+page['note'],bold_lead='Lưu ý:')
 p=para('Đối chiếu mã nguồn: '+page['source']);p.paragraph_format.space_after=Pt(0)
 for r in p.runs:r.font.size=Pt(8.5);r.font.color.rgb=RGBColor.from_string('56625D')

target=OUT/'SO_DO_NGUYEN_LY_TUNG_CHUC_NANG_AN_NHIEN.docx';doc.save(target)
(WORK/'outline.json').write_text(json.dumps({'expectedPages':len(PAGES)+1,'sections':[p['title'] for p in PAGES]},ensure_ascii=False,indent=2),encoding='utf-8')
print(target)
