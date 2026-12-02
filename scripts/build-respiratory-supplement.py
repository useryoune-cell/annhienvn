"""Build a supplementary Word document on respiratory signals and product scope."""
from pathlib import Path
import ast,math
from PIL import Image,ImageDraw,ImageFont
from docx import Document
from docx.shared import Inches,Pt,RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT,WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output/word';OUT.mkdir(parents=True,exist_ok=True)
WORK=ROOT/'artifacts/respiratory-supplement';WORK.mkdir(parents=True,exist_ok=True)
FONT=Path('C:/Windows/Fonts/arial.ttf');BOLD=Path('C:/Windows/Fonts/arialbd.ttf')
W,H=1480,780;INK='#263c39';LINE='#526f68'
COLORS={'input':('#e7f2fc','#5189ae'),'process':('#ffffff','#538676'),'decision':('#fff3d5','#b78b38'),'store':('#e4f2e9','#4e8c6d'),'output':('#f0e9fa','#9277b2'),'error':('#fce9e7','#bd6b65'),'future':('#f0f1f2','#8b9296')}
# Reuse only the existing diagram primitives, without running the old builder.
tree=ast.parse((ROOT/'scripts/build-flow-word.py').read_text(encoding='utf-8'))
helpers=[node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name in {'font','wrap','diagram','lenh','n'}]
exec(compile(ast.Module(body=helpers,type_ignores=[]),'diagram_helpers','exec'),globals())

doc=Document();sec=doc.sections[0]
sec.page_width=Inches(8.2677);sec.page_height=Inches(11.6929)
sec.top_margin=Inches(.62);sec.bottom_margin=Inches(.62);sec.left_margin=Inches(.68);sec.right_margin=Inches(.68)
for name,size in [('Normal',11),('Title',25),('Subtitle',12),('Heading 1',19),('Heading 2',12),('Caption',9)]:
 st=doc.styles[name];st.font.name='Arial';st.font.size=Pt(size);st.font.color.rgb=RGBColor(0,0,0)
 st.paragraph_format.space_after=Pt(6);st.paragraph_format.space_before=Pt(0 if name in ['Title','Normal'] else 8);st.paragraph_format.line_spacing=1.10
 st._element.get_or_add_rPr().rFonts.set(qn('w:eastAsia'),'Arial')
for border in list(doc.styles.element.xpath('.//w:pBdr')):border.getparent().remove(border)
doc.core_properties.title='Bổ sung sơ đồ xử lý dấu hiệu hô hấp và so sánh AI'
doc.core_properties.author='Dự án An Nhiên'
doc.core_properties.subject='Sơ đồ thiết kế đề xuất và phân biệt chức năng hiện có với khả năng chưa kiểm chứng'
footer=sec.footer.paragraphs[0];footer.alignment=WD_ALIGN_PARAGRAPH.RIGHT
r=footer.add_run('Bổ sung An Nhiên   |   ');r.font.size=Pt(8)
fld=OxmlElement('w:fldSimple');fld.set(qn('w:instr'),'PAGE');footer._p.append(fld)

def p(text,bold=None,style=None):
 para=doc.add_paragraph(style=style)
 if bold and text.startswith(bold):para.add_run(bold).bold=True;para.add_run(text[len(bold):])
 else:para.add_run(text)
 return para
def status(text):
 para=p(text);para.runs[0].italic=True;para.runs[0].font.size=Pt(10)
def pic(path,caption,alt):
 para=doc.add_paragraph();para.paragraph_format.space_after=Pt(2);para.paragraph_format.keep_with_next=True
 shape=para.add_run().add_picture(str(path),width=Inches(6.85));shape._inline.docPr.set('descr',alt)
 cap=p(caption,style='Caption');cap.runs[0].font.color.rgb=RGBColor.from_string('52605C')
def table(headers,rows,widths):
 t=doc.add_table(rows=1,cols=len(headers));t.alignment=WD_TABLE_ALIGNMENT.CENTER;t.autofit=False
 for c,w in zip(t.columns,widths):c.width=Inches(w)
 values=[headers]+rows
 for row_index,values_row in enumerate(values):
  cells=t.rows[0].cells if row_index==0 else t.add_row().cells
  for col,(cell,text) in enumerate(zip(cells,values_row)):
   cell.width=Inches(widths[col]);cell.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER
   para=cell.paragraphs[0];para.paragraph_format.line_spacing=1.05;para.paragraph_format.space_after=Pt(3);para.paragraph_format.space_before=Pt(3)
   run=para.add_run(text);run.font.size=Pt(10.1);run.bold=row_index==0
   if row_index==0:run.font.color.rgb=RGBColor(255,255,255)
   pr=cell._tc.get_or_add_tcPr();borders=OxmlElement('w:tcBorders')
   for edge in ['top','left','bottom','right']:
    item=OxmlElement('w:'+edge);item.set(qn('w:val'),'single');item.set(qn('w:sz'),'5');item.set(qn('w:color'),'D9D9D9');borders.append(item)
   pr.append(borders);margins=OxmlElement('w:tcMar')
   for edge in ['top','left','bottom','right']:
    item=OxmlElement('w:'+edge);item.set(qn('w:w'),'95');item.set(qn('w:type'),'dxa');margins.append(item)
   pr.append(margins);shade=OxmlElement('w:shd');shade.set(qn('w:fill'),'214B63' if row_index==0 else 'F3F7F9' if row_index%2==0 else 'FFFFFF');pr.append(shade)
  row=t.rows[row_index];row._tr.get_or_add_trPr().append(OxmlElement('w:cantSplit'))
  if row_index==0:row._tr.get_or_add_trPr().append(OxmlElement('w:tblHeader'))
 return t
def step(num,text):
 para=doc.add_paragraph();para.add_run(f'{num}. ').bold=True;para.add_run(text)

# Page 1
doc.add_heading('Bổ sung nguyên lý xử lý\ndấu hiệu hô hấp và so sánh AI',0)
p('Ho   Thở gấp   Thở hoặc lời nói ngắt quãng',style='Subtitle')
p('Tài liệu mô tả cách tổ chức xử lý khi có nghi vấn và cách phối hợp với người chăm sóc. Mục tiêu là giữ căn cứ, hỏi lại đúng thông tin và hướng dẫn bước tiếp theo; chưa phải hệ thống chẩn đoán bệnh từ âm thanh.')
status('Ngày 02/12/2026 · Các sơ đồ nghi vấn dưới đây là thiết kế đề xuất. Chưa có bộ phát hiện hô hấp được kiểm định; Voice thật đang bị chặn bởi lỗi quyền 403.')
flow=diagram('01-overall',[
 n('a',0,0,'input','Báo ho hoặc thở gấp\nLời nói ngắt quãng'),
 n('b',1,0,'decision','Người dùng báo\ndấu hiệu nặng'),
 n('c',2,0,'error','Gọi 115 hoặc cấp cứu\nKhông chờ AI'),
 n('d',1,1,'process','Đồng ý ghi và lưu\nKhông đồng ý thì dừng'),
 n('e',2,1,'decision','Âm thanh\nđủ rõ không'),
 n('f',2,2,'error','Chưa đủ dữ liệu\nKhông kết luận an toàn'),
 n('g',1,2,'input','Xác nhận triệu chứng\nVà hoàn cảnh xảy ra'),
 n('h',0,2,'output','Ghi nhận nghi vấn\nHướng dẫn bước tiếp'),
 n('i',0,1,'store','Lưu căn cứ và thời gian\nTheo lựa chọn chia sẻ')
],[('a','b'),('b','c','Có'),('b','d','Không'),('d','e'),('e','f','Không'),('e','g','Có'),('g','h'),('h','i')])
pic(flow,'Hình 1  Luồng tổng quan đề xuất khi có nghi vấn dấu hiệu hô hấp','Kiểm tra dấu hiệu nặng do người dùng báo trước khi ghi âm. Dữ liệu âm thanh không rõ không cho phép kết luận an toàn.')
doc.add_heading('Chú thích quan trọng',2)
p('Dấu hiệu cần hỗ trợ khẩn cấp gồm khó thở nặng, không nói được thành câu vì hụt hơi, tím tái, đau ngực nặng hoặc ho ra máu nhiều. Tại Việt Nam, gọi 115 hoặc đến cấp cứu; không chờ kết quả ghi âm, AI hay phản hồi của admin. [1][2]',bold='Dấu hiệu cần hỗ trợ khẩn cấp')
p('Nhánh “Không” chỉ nghĩa là chưa có báo cáo dấu hiệu nặng, không có nghĩa đã loại trừ nguy hiểm. Nếu triệu chứng tiếp diễn, mới xuất hiện hoặc nặng lên, cần liên hệ cơ sở y tế để được đánh giá.')
p('Màu xanh dương: đầu vào. Trắng: xử lý. Vàng: điều kiện. Xanh lá: lưu dữ liệu. Tím: đầu ra. Đỏ nhạt: lỗi hoặc ưu tiên hỗ trợ. Xám nét đứt: phần đề xuất chưa triển khai.',style='Caption')

# Page 2
doc.add_page_break();doc.add_heading('01  Tách tín hiệu âm thanh khỏi suy luận AI',1)
p('Ba nhóm cần được phân biệt: tiếng ho trong đoạn ghi, thở gấp hoặc thở ngắt quãng do người dùng báo và khoảng ngắt trong lời nói. Một khoảng lặng không tự chứng minh người dùng đang hụt hơi hoặc mắc bệnh.')
status('Sơ đồ đề xuất · Các bộ phân tích khối xám chưa có trong bản hiện tại')
flow=diagram('02-signals',[
 n('a',0,0,'input','Đoạn âm thanh\nĐã có sự đồng ý'),
 n('b',1,0,'process','Kiểm tra chất lượng\nVAD chỉ hỗ trợ chốt câu'),
 n('c',2,0,'future','Bộ phân tích chuyên biệt\nCần phát triển và kiểm định'),
 n('d',0,1,'future','Ứng viên tiếng ho\nMốc đoạn âm nghi vấn'),
 n('e',1,1,'future','Âm thở nghi bất thường\nChưa đo được nhịp thở'),
 n('f',2,1,'future','Khoảng ngắt khi nói\nChưa suy ra nguyên nhân'),
 n('g',1,2,'process','AI hỗ trợ giải thích\nNêu dữ kiện còn thiếu'),
 n('h',2,2,'output','Hỏi người dùng xác nhận\nKhông tự gán bệnh'),
 n('i',0,2,'store','Lưu nguồn và trạng thái\nNghi vấn chưa xác nhận')
],[('a','b'),('b','c'),('c','d'),('c','e'),('c','f'),('d','g'),('e','g'),('f','g'),('g','h'),('g','i')])
pic(flow,'Hình 2  Luồng phân tích đề xuất và vai trò giới hạn của AI tạo sinh','Các nhánh ho, âm thở và khoảng ngắt đều là bộ phân tích tương lai. AI giải thích dữ kiện và hỏi lại, không thay thế phép đo hoặc chẩn đoán.')
step(1,'Ho: nếu xây bộ phát hiện, đầu ra trước hết chỉ là đoạn âm nghi có tiếng ho và mốc thời gian. Không suy ra số lần ho cả ngày từ một đoạn ghi ngắn; không tự gán ho do viêm phổi, hen hoặc bệnh khác.')
step(2,'Thở gấp: cần hỏi người dùng có thực sự khó thở hay vừa vận động. Không lấy số nhịp lời nói, độ lớn tiếng mic hoặc khoảng im lặng làm nhịp thở. Muốn đo nhịp thở cần phương pháp và kiểm định phù hợp.')
step(3,'Ngắt quãng khi nói có thể do cách nói, cảm xúc, tiếng ồn, mic bị che hoặc mất gói âm thanh. Nếu người dùng báo thở ngắt quãng, cần xác nhận trực tiếp thay vì suy ra từ khoảng lặng. VAD hỗ trợ chốt câu, không phải bộ phát hiện bệnh hô hấp hay thần kinh.')
p('Bản ghi phải phân biệt nguồn “thành viên tự báo”, “quan sát âm thanh chưa kiểm chứng” và “nhận xét của AI”. Không tự sinh số đo SpO2, nhịp thở hay phần trăm tin cậy khi chưa có phép đo và hiệu chuẩn.',bold='Bản ghi phải phân biệt')

# Page 3
doc.add_page_break();doc.add_heading('02  Xác nhận nghi vấn và phối hợp với admin',1)
p('Người dùng cần được hỗ trợ trước; việc chia sẻ cho gia đình đi theo sự đồng ý và quyền xem. Dữ liệu chưa xác nhận không tự trở thành số liệu bệnh lý trong báo cáo.')
status('Thiết kế đề xuất · Phân quyền và dashboard đã có · Trích xuất tự động và thông báo chủ động chưa có')
flow=diagram('03-caregiver',[
 n('a',0,0,'input','Nghi vấn và thông tin\nThành viên xác nhận'),
 n('b',1,0,'decision','Người dùng báo\nkhó thở nặng'),
 n('c',2,0,'error','Ưu tiên gọi 115\nKhông đợi admin'),
 n('d',1,1,'process','Ghi nhận triệu chứng\nKhông tự gán chẩn đoán'),
 n('e',2,1,'decision','Thành viên\nđồng ý chia sẻ'),
 n('f',2,2,'output','Không chia sẻ\nChỉ thành viên xem'),
 n('g',1,2,'store','Bản ghi được chia sẻ\nĐúng người và ngày'),
 n('h',0,2,'output','Admin xem bản gốc\nLiên hệ hỏi thăm'),
 n('i',0,1,'future','Thông báo chủ động\nChưa triển khai')
],[('a','b'),('b','c','Có'),('b','d','Không'),('d','e'),('e','f','Không'),('e','g','Có'),('g','h'),('g','i','Dự kiến')])
pic(flow,'Hình 3  Luồng xác nhận chia sẻ và hỗ trợ của gia đình','Thông tin nặng do người dùng báo được ưu tiên xử trí. Chia sẻ không bắt buộc, thông báo chủ động vẫn là đề xuất.')
doc.add_heading('Nội dung cần giữ trong một bản ghi',2)
p('Người được ghi nhận và thời gian; triệu chứng tự khai; đoạn âm gốc nếu đã đồng ý lưu; nhận xét và giới hạn của AI; trạng thái đã/chưa xác nhận; lựa chọn chia sẻ; hành động người dùng đã chủ động thực hiện. Đây là cấu trúc đề xuất bổ sung, chưa được tự tạo từ Voice hiện tại.')
doc.add_heading('Ví dụ minh họa không phải dữ liệu người bệnh',2)
step(1,'Âm nền lớn, nghe không rõ: ghi “Chưa đủ dữ liệu”. Có thể mời ghi lại nếu người dùng thấy an toàn và đồng ý; không hiển thị “bình thường”.')
step(2,'Người dùng nói “mình ho và cảm thấy hụt hơi khi nói”: hỏi lại thời điểm, diễn biến và dấu hiệu nặng. Nếu tiếp diễn hoặc nặng lên, hướng dẫn liên hệ cơ sở y tế; không tự kết luận chỉ do lo âu.')
step(3,'Người dùng báo đang khó thở nặng hoặc không nói được thành câu do hụt hơi: hướng dẫn gọi 115/cấp cứu. Không yêu cầu ghi âm cho đủ, chờ AI hoặc đợi admin đọc thông báo.')

# Page 4
doc.add_page_break();doc.add_heading('03  An Nhiên khác công cụ chat AI đa dụng ở đâu',1)
p('An Nhiên cũng sử dụng AI tạo sinh qua SkyTruong, chưa có mô hình nền tảng hoặc bộ nhận diện bệnh tự huấn luyện. Khác biệt hiện có là cách tổ chức quy trình, dữ liệu và phối hợp chăm sóc; chưa có bằng chứng chính xác hơn công cụ AI khác.')
rows=[
 ('Bản chất AI','Dùng mô hình sinh nội dung, hiểu ảnh hoặc âm thanh tùy sản phẩm.','Cũng dùng AI tạo sinh; không tuyên bố có mô hình nền tảng riêng.'),
 ('Hiểu ho và âm thở','Có thể nhận âm thanh ở một số công cụ; nhận xét không mặc nhiên là chẩn đoán.','Có luồng ghi ho và Realtime; chưa có bộ phát hiện ho/thở gấp được kiểm định, Voice thật còn lỗi quyền.'),
 ('Nguồn dữ kiện','Người dùng cung cấp nội dung và ngữ cảnh; cách quản lý tùy nền tảng.','Gắn bản ghi với người, ngày và gia đình. Điểm tâm trạng, tỷ lệ ăn do thành viên xác nhận/tự nhập.'),
 ('Theo dõi diễn biến','Thường cần tổng hợp dữ liệu hoặc yêu cầu AI phân tích thêm; một số sản phẩm có công cụ riêng.','Có biểu đồ, bảng theo thành viên và thời gian; giữ dữ liệu gốc, không biến ngày thiếu dữ liệu thành số 0.'),
 ('Người chăm sóc','Một cuộc chat riêng chưa tự tạo quy trình chăm sóc nhiều người; tùy sản phẩm có chia sẻ.','Phòng gia đình, mã mời, owner/admin/member và quyền xem thông tin được chia sẻ.'),
 ('Dữ liệu riêng tư','Cơ chế lưu và chia sẻ phụ thuộc từng dịch vụ.','Tâm sự mặc định riêng tư; admin không sửa/xóa thay chủ nội dung, dữ liệu cách ly theo gia đình.'),
 ('Khi có nghi vấn','Có thể gợi ý câu hỏi và hướng dẫn tìm hỗ trợ.','Định hướng ghép triệu chứng đã xác nhận với nguồn và lịch sử; chưa có luồng hô hấp tự động như hình 1–3.'),
 ('Thông báo và cảnh báo','Tùy sản phẩm và khả năng tích hợp.','Dashboard có đánh dấu một số bản ghi tự khai; Web Push/SMS/email và cảnh báo hô hấp tự động chưa triển khai.'),
]
table(['Tiêu chí','Công cụ chat AI đa dụng','An Nhiên hiện tại và giới hạn'],rows,[1.04,2.72,3.09])
doc.add_heading('Cách trình bày điểm khác biệt',2)
p('“An Nhiên ứng dụng AI tạo sinh để hỗ trợ gia đình chăm sóc theo từng người và theo thời gian, kết hợp dữ liệu được xác nhận, phân quyền chia sẻ và bảng theo dõi cho người chăm sóc.”')
p('Không dùng “phát hiện bệnh qua tiếng ho”, “đo nhịp thở bằng VAD” hoặc “dự đoán đột quỵ qua giọng nói” làm thành tích đã đạt. Tính năng tương tự cũng có thể được xây trên AI khác; điểm khác biệt phải được đánh giá bằng hiệu quả sử dụng thực tế.')

# Page 5
doc.add_page_break();doc.add_heading('04  Hiện trạng và điều kiện trước khi triển khai',1)
p('Các sơ đồ đề xuất cần được phát triển và kiểm thử riêng trước khi đưa vào sử dụng. Một phản hồi AI nghe có lý không thay thế kiểm định nhận diện âm thanh và đánh giá y khoa.')
table(['Hạng mục','Hiện trạng ngày 02/12/2026','Việc còn cần làm'],[
 ('Ghi và lưu âm thanh','Đã có mã thu mic, lưu transcript/audio và phát lại; kiểm thử mô phỏng.','Thử micro, loa, tệp lưu trên Android/iPhone và bản deploy thật.'),
 ('Realtime 2.1','Đã chuyển sang proxy WebSocket, giọng marin, PCM 24 kHz. Khóa đang thử trả 403 scope_denied.','Kiểm tra quyền với SkyTruong rồi thử phiên nói–nghe thật.'),
 ('Nhận xét tiếng ho','Có luồng ghi riêng và yêu cầu nhận xét; không chẩn đoán từ ho.','Kiểm tra đường âm thanh thật; đánh giá an toàn và độ đúng với chuyên môn.'),
 ('Thở gấp và ngắt quãng','Chưa có bộ phát hiện chuyên biệt hoặc phép đo nhịp thở tự động.','Xây phương pháp, thu dữ liệu có sự đồng ý, gán nhãn và kiểm định theo thiết bị.'),
 ('Dashboard gia đình','Đã có bảng/biểu đồ từ bữa ăn và bản ghi sức khỏe tự nhập.','Chưa tự chuyển Voice thành bản ghi triệu chứng đã xác nhận.'),
 ('Thông báo chủ động','Chưa triển khai cảnh báo hô hấp hay thông báo đẩy cho admin.','Chốt quy tắc, người nhận, chống trùng, quyền riêng tư và cách xử lý khi chưa ai đọc.'),
],[1.29,2.78,2.78])
doc.add_heading('Cách đánh giá phần nhận diện đề xuất',2)
p('Cần dữ liệu ho, âm thở, lời nói thường và nhiễu được gán nhãn đúng; tách người ghi giữa tập phát triển và kiểm thử. Báo cáo cả bỏ sót, báo nhầm và trường hợp không đủ dữ liệu; đánh giá riêng theo loại thiết bị và môi trường. Chưa đặt ngưỡng nguy hiểm hoặc phần trăm độ chính xác khi chưa có dữ liệu kiểm định.')
doc.add_heading('Nguồn và phạm vi đối chiếu',2)
p('[1] NHS, Shortness of breath, truy cập 02/12/2026. Đối chiếu dấu hiệu khó thở nặng; số cấp cứu trong tài liệu được ghi theo Việt Nam là 115.')
source=p('https://www.nhs.uk/symptoms/shortness-of-breath/');source.runs[0].font.size=Pt(10)
p('[2] Mã nguồn An Nhiên: server.mjs, realtime.mjs, public/app.js, public/skytruong-voice-client.js, health.mjs và public/health.js. Các chỉ dẫn an toàn hiện có được đối chiếu cùng luồng ghi ho, VAD và quyền chia sẻ.')
p('[3] Tài liệu dự án: docs/SKYTRUONG_REALTIME.md, docs/ADMIN_HEALTH.md và docs/SO_SANH_AN_NHIEN_VA_AI_TAO_SINH.md. Bổ sung này mô tả thiết kế, không tự thay đổi mã ứng dụng hoặc xác nhận triển khai thành công.')

target=OUT/'BO_SUNG_SO_DO_HO_THO_GAP_VA_SO_SANH_AI_AN_NHIEN.docx'
doc.save(target);print(target)
