<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-white.svg">
  <img src="docs/images/logo.svg" alt="ManyZ" height="64">
</picture>

### Nhiều tài khoản Zalo trong một cửa sổ, có AI trả lời khách thay bạn

Dành cho người bán hàng online, chăm sóc khách hàng và bất kỳ ai cần dùng nhiều Zalo cùng lúc trên máy tính.

<a href="https://github.com/minhvudev/manyz/releases/latest"><img src="https://img.shields.io/github/v/release/minhvudev/manyz?label=T%E1%BA%A3i%20v%E1%BB%81&style=for-the-badge&color=0B0B6B" alt="Tải về"></a>
&nbsp;
<img src="https://img.shields.io/badge/Windows-10%20%7C%2011-41E2AC?style=for-the-badge" alt="Windows 10, 11">

<br><br>

<img src="docs/images/main-light.png" alt="Cửa sổ chính của ManyZ" width="860">

</div>

<br>

## Vì sao chọn ManyZ

- **Không cần mở nhiều trình duyệt.** Mỗi tài khoản Zalo nằm gọn trong một biểu tượng ở thanh bên, bấm một cái là chuyển.
- **Đăng nhập một lần, dùng mãi.** Tắt máy mở lại vẫn giữ nguyên đăng nhập của từng tài khoản.
- **AI trả lời khách theo đúng thông tin cửa hàng của bạn**, kể cả lúc bạn đang bận hay ngoài giờ.
- **Biết khách hỏi gì nhiều nhất** nhờ trang thống kê có biểu đồ trực quan.
- **Miễn phí** khi dùng AI Google Gemini gói miễn phí.

<br>

## Tính năng

### Nhiều tài khoản Zalo, mỗi tài khoản một "ngăn" riêng

Thêm bao nhiêu tài khoản tùy thích. Các tài khoản tách biệt hoàn toàn với nhau, không lẫn tin nhắn hay đăng nhập. Ảnh đại diện và tên Zalo được lấy tự động sau khi đăng nhập, số tin chưa đọc hiện ngay trên biểu tượng.

- Chuyển tài khoản bằng một cú bấm hoặc phím tắt **Ctrl + 1…9**
- Chấm màu cho biết tài khoản nào đang bật AI trả lời

### AI trả lời khách theo kịch bản của bạn

Bạn soạn "kịch bản" gồm sản phẩm, giá, phí giao hàng, chính sách đổi trả, cách xưng hô… AI sẽ dựa vào đó để trả lời khách, **chỉ nói những gì có trong kịch bản**. Câu nào kịch bản không có, AI xin khách chờ và báo cho bạn xử lý.

<div align="center">
<img src="docs/images/chat.gif" alt="Chat thử với AI theo kịch bản" width="860">
<br><sub>Chat thử ngay trong ứng dụng trước khi bật cho khách thật</sub>
</div>

<br>

Hai chế độ cho từng tài khoản:

| Chế độ | AI làm gì |
|---|---|
| **Gợi ý** | Soạn sẵn câu trả lời vào ô chat, bạn đọc lại rồi tự bấm gửi |
| **Tự động** | Tự trả lời khách, có nhịp gõ chữ giống người thật |

Mỗi tài khoản Zalo có thể dùng một kịch bản riêng, ví dụ tài khoản bán quần áo và tài khoản bán mỹ phẩm.

### Kịch bản lấy từ file hoặc Google Sheets, Google Docs

Soạn trực tiếp trong ManyZ, tải lên file `.txt`, hoặc dán link **Google Sheets / Google Docs**. Khi bạn sửa bảng giá trên Google, ManyZ tự cập nhật theo.

<img src="docs/images/settings-scripts.png" alt="Quản lý kịch bản và chat thử" width="860">

### Trả lời cả khách chưa kết bạn

Khách mới thường nhắn tin khi chưa kết bạn, nên tin của họ nằm trong mục "Tin nhắn từ người lạ" và Zalo không báo cho bạn. ManyZ tự theo dõi mục này để AI trả lời được cả khách mới.

### Thống kê trực quan

Xem bao nhiêu tin nhắn mỗi ngày, giờ nào khách nhắn nhiều nhất, khách hỏi về chủ đề gì (giá, size, giao hàng, chốt đơn, khiếu nại…), câu hỏi nào AI chưa trả lời được để bổ sung vào kịch bản. Xuất báo cáo ra Excel chỉ với một nút bấm.

<div align="center">
<img src="docs/images/stats.gif" alt="Trang thống kê" width="860">
</div>

### Chọn AI theo nhu cầu

| Dịch vụ AI | Chi phí |
|---|---|
| **Google Gemini** (mặc định) | Miễn phí |
| Google Gemini trả phí, OpenAI (ChatGPT), Anthropic Claude | Trả theo lượng dùng |
| DeepSeek, Groq, OpenRouter, xAI | Tùy dịch vụ |

<img src="docs/images/settings-ai.png" alt="Chọn dịch vụ AI" width="860">

### Giao diện sáng và tối

Bấm biểu tượng mặt trăng ở thanh bên để chuyển. Giao diện được thiết kế theo màu nhận diện ManyZ, dễ nhìn cả ngày lẫn đêm.

<div align="center">
<img src="docs/images/theme.gif" alt="Chuyển giao diện sáng và tối" width="860">
</div>

### An toàn khi dùng AI

- Giới hạn số tin AI gửi mỗi giờ, cho từng tài khoản và từng khách
- Chỉ trả lời người nhắn tới trước, mặc định không trả lời trong nhóm
- Không bao giờ ghi đè lên tin nhắn bạn đang soạn dở
- Tự nhường bạn trả lời khi bạn đang mở đúng tài khoản đó
- Một nút tạm dừng AI cho tất cả tài khoản

### Tự động cập nhật

ManyZ tự tải bản mới ở chế độ nền. Khi xong chỉ cần khởi động lại, mọi tài khoản và cài đặt vẫn giữ nguyên.

<br>

## Cài đặt

1. Tải file **ManyZ-Setup** ở trang [Tải về](https://github.com/minhvudev/manyz/releases/latest).
2. Mở file để cài. Nếu Windows hiện thông báo bảo vệ, bấm **More info** rồi **Run anyway**.
3. Mở ManyZ, bấm **+** để thêm tài khoản, rồi quét mã QR bằng Zalo trên điện thoại.

> Bản **ManyZ-Portable** chạy ngay không cần cài, nhưng không tự cập nhật.

## Bắt đầu dùng AI trong 3 bước

1. **Kết nối AI:** vào Cài đặt, mục *Kết nối AI*, lấy key Gemini miễn phí tại [Google AI Studio](https://aistudio.google.com/apikey) rồi dán vào.
2. **Thêm kịch bản:** vào mục *Kịch bản*, dùng kịch bản mẫu rồi sửa theo cửa hàng của bạn, hoặc tải lên từ file, Google Sheets.
3. **Bật cho tài khoản:** vào mục *Tài khoản*, chọn chế độ *Gợi ý* để thử trước, sau đó chuyển sang *Tự động*.

Nhớ bật **thông báo tin nhắn trên máy tính** trong phần cài đặt của Zalo Web ở mỗi tài khoản.

<br>

## Câu hỏi thường gặp

**ManyZ có miễn phí không?**
Có. Bạn chỉ trả phí nếu chọn dùng dịch vụ AI trả phí.

**ManyZ có đọc trộm tin nhắn của tôi không?**
Không. Mọi dữ liệu (tài khoản, kịch bản, thống kê) chỉ lưu trên máy tính của bạn. Tin nhắn chỉ được gửi tới dịch vụ AI bạn chọn khi cần soạn câu trả lời. Lưu ý: ở gói Gemini miễn phí, Google có thể dùng nội dung này để cải thiện dịch vụ.

**Tài khoản Zalo có bị khóa không?**
Chế độ *Gợi ý* (bạn tự bấm gửi) an toàn như dùng Zalo bình thường. Chế độ *Tự động* có thể vi phạm điều khoản của Zalo nếu dùng quá đà, nên hãy thử trên tài khoản phụ trước và giữ các giới hạn an toàn.

**Có dùng được trên điện thoại hoặc Mac không?**
Hiện ManyZ chỉ có bản cho Windows 10 và 11.

**Gọi video, gửi file lớn được không?**
ManyZ dùng Zalo Web chính thức nên có đầy đủ tính năng của Zalo Web. Một số tính năng chỉ có trên Zalo PC (như gửi file lớn tới 1 GB) thì không có.

<br>

## Lưu ý

- ManyZ là dự án độc lập, không liên kết với VNG hay Zalo.
- Vui lòng tuân thủ [điều khoản sử dụng của Zalo](https://zalo.me/zalo/dieu-khoan). Không dùng ManyZ để gửi tin nhắn rác hay quấy rối.

<br>

<div align="center">
<sub>Dành cho nhà phát triển: xem <a href="docs/DEVELOPMENT.md">hướng dẫn kỹ thuật</a>.</sub>
</div>
