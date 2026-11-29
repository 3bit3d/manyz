# ManyZ — Đăng nhập nhiều tài khoản Zalo

Ứng dụng máy tính giúp đăng nhập **nhiều tài khoản Zalo cùng lúc** trên **Windows**.
Mã nguồn nằm trong thư mục [`desktop/`](desktop/) (Electron).

ManyZ không sửa đổi Zalo, không gọi API ẩn. Nó chỉ mở **Zalo Web (chat.zalo.me)** trong nhiều
"hộp" trình duyệt tách biệt — mỗi hộp có cookie, bộ nhớ và phiên đăng nhập riêng — giống như
bạn dùng nhiều trình duyệt khác nhau, nhưng gọn trong một ứng dụng.

```
ManyZ/
├── desktop/                 Ứng dụng máy tính (Electron)
│   ├── package.json
│   └── src/
│       ├── main.js          Quản lý cửa sổ, mỗi tài khoản = 1 partition "persist:zalo-<id>"
│       ├── preload.js       Cầu nối an toàn giữa thanh bên và tiến trình chính
│       ├── renderer/        Thanh bên chọn tài khoản (HTML/CSS/JS)
│       ├── zalo-preload.js  Chạy trong Zalo Web: bắt tin mới, mở hội thoại, gõ & gửi trả lời
│       ├── ai/providers/    Kết nối Gemini, OpenAI, Claude, dịch vụ tương thích OpenAI
│       ├── assets/          Logo, icon (chữ Z trích từ logo gốc)
│       ├── theme.css        Màu & thành phần giao diện theo nhận diện thương hiệu
│       ├── ai/engine.js     Hàng đợi, giới hạn an toàn, prompt theo kịch bản
│       ├── store.js         Lưu cài đặt AI, kịch bản, nhật ký
│       ├── stats.js         Tính số liệu cho trang Thống kê, xuất CSV
│       ├── updater.js       Tự cập nhật qua GitHub Releases
│       ├── sample-script.md Kịch bản mẫu
│       └── settings/        Cửa sổ Cài đặt, Thống kê
└── desktop/build/           Icon cho file cài đặt (icon.ico)
```

---

## Cài đặt & chạy

### Chạy thử

Cần [Node.js](https://nodejs.org) 18 trở lên.

```powershell
cd desktop
npm install
npm start
```

> **Lỗi "Electron failed to install correctly"?** Với npm 11 / Node 26, script tải Electron có
> thể bị chặn hoặc giải nén dở. Cách sửa:
> ```powershell
> npm install-scripts approve electron
> $zip = Get-ChildItem "$env:LOCALAPPDATA\electron\Cache" -Recurse -Filter "electron-*-win32-x64.zip" | Select-Object -First 1
> Expand-Archive $zip.FullName node_modules\electron\dist -Force
> Set-Content node_modules\electron\path.txt "electron.exe" -NoNewline
> ```

### Đóng gói bản cài đặt (không phát hành)

```powershell
cd desktop
npm run dist
```

Kết quả trong `desktop/dist/`: `ManyZ-Setup-<phiên bản>.exe` (bộ cài, **tự cập nhật được**) và
`ManyZ-Portable-<phiên bản>.exe` (chạy ngay không cần cài, **không tự cập nhật**).

- **Lỗi "Cannot create symbolic link" khi đóng gói:** gói công cụ `winCodeSign` chứa vài liên kết của macOS
  mà Windows chỉ cho tạo khi có quyền quản trị. Cách nhanh nhất: bật
  *Settings → System → For developers → Developer Mode* rồi chạy lại. Hoặc giải nén thủ công
  (2 lỗi về file `.dylib` có thể bỏ qua):
  ```powershell
  $c = "$env:LOCALAPPDATA\electron-builder\Cache\winCodeSign"
  $a = Get-ChildItem $c -Filter *.7z | Select-Object -First 1
  node_modules\7zip-bin\win\x64\7za.exe x -y $a.FullName "-o$c\winCodeSign-2.6.0"
  ```
- Bản cài đặt và bản chạy thử (`npm start`) **dùng chung thư mục dữ liệu** (`%APPDATA%\manyz-desktop\`),
  nên cài bản `.exe` vẫn giữ nguyên các tài khoản đã đăng nhập, key AI và kịch bản.
- Bản chưa được ký số, nên lần đầu chạy Windows SmartScreen có thể cảnh báo: bấm **More info → Run anyway**.

### Tự cập nhật & phát hành bản mới (GitHub Releases)

Bản cài đặt tự kiểm tra bản mới trên GitHub khi mở và mỗi 4 giờ, tải ngầm, rồi hỏi
**"Khởi động lại & cập nhật"** (chọn *Để sau* thì bản mới tự cài khi tắt ManyZ). Xem/kiểm tra tay ở
**Cài đặt → Cập nhật**. Repo phải để **công khai (Public)** để máy người dùng tải được bản cập nhật.

**Chuẩn bị (một lần):**
1. Repo: [github.com/minhvudev/manyz](https://github.com/minhvudev/manyz) (đã điền sẵn trong `desktop/package.json`, mục `build.publish`).
2. Tạo token: GitHub → *Settings → Developer settings → Personal access tokens → Fine-grained tokens* →
   chọn repo `ManyZ`, quyền **Contents: Read and write**. Không đưa token vào mã nguồn.

**Mỗi lần phát hành:**
1. Tăng `version` trong `desktop/package.json` (ví dụ `1.0.0` → `1.0.1`).
2. Chạy:
   ```powershell
   cd desktop
   $env:GH_TOKEN = "dán_token_vào_đây"
   npm run release
   ```
   Lệnh này đóng gói và tạo bản phát hành `v1.0.1` trên GitHub kèm file `latest.yml` mà ứng dụng dùng để
   nhận biết bản mới.
3. (Tuỳ chọn) Vào trang Releases trên GitHub, sửa phần mô tả – nội dung này hiện trong ManyZ ở mục
   "Có gì mới".

### Cách dùng

| Thao tác | Cách làm |
|---|---|
| Thêm tài khoản | Bấm nút **+** ở thanh bên → đặt tên → quét mã QR bằng Zalo trên điện thoại |
| Chuyển tài khoản | Bấm vào biểu tượng tài khoản, hoặc **Ctrl+1 … Ctrl+9** |
| Đổi tên / tải lại / xoá | **Chuột phải** vào biểu tượng tài khoản |
| Ảnh đại diện | Sau khi đăng nhập, ManyZ tự lấy ảnh đại diện Zalo của tài khoản để hiển thị trên thanh bên |
| Tin chưa đọc | Số đỏ trên biểu tượng; tổng số hiện trên tiêu đề cửa sổ |

### Thống kê

Bấm nút **Thống kê** (biểu tượng cột) ở thanh bên. Chọn khoảng thời gian (Hôm nay / 7 ngày / 30 ngày /
Tuỳ chọn) và tài khoản; bấm **Xuất Excel** để lưu file CSV.

| Phần | Nội dung |
|---|---|
| 4 ô số liệu | Tin nhắn nhận được, số khách, tỉ lệ AI tự xử lý, thời gian phản hồi trung bình — kèm % tăng/giảm so với kỳ trước |
| Kết quả xử lý (biểu đồ tròn) | Đã gửi tự động / Đã soạn sẵn / Chuyển cho người / Lỗi / Bỏ qua |
| Khách có nhắn tiếp? | Trong 24 giờ sau câu trả lời: nhắn tiếp / im lặng / đang chờ |
| Theo ngày, theo giờ (biểu đồ cột) | Lượng tin mỗi ngày và giờ cao điểm trong ngày |
| Theo tài khoản, theo chủ đề | So sánh các tài khoản; khách hỏi giá, sản phẩm, giao hàng, đổi trả, chốt đơn, khiếu nại… |
| Bảng | Khách nhắn nhiều nhất; câu hỏi AI chưa xử lý được (gợi ý bổ sung kịch bản) |

Lưu ý: ManyZ chỉ đếm tin đến khi ứng dụng đang mở (qua thông báo của Zalo Web); tin bạn tự trả lời
trong Zalo không được ghi. Chủ đề do AI gắn khi trả lời, nên chỉ có ở tài khoản bật AI. Dữ liệu lưu
trên máy trong `incoming.jsonl` và `ai-log.jsonl`.

### Giao diện sáng / tối

Bấm nút **mặt trăng / mặt trời** ở thanh bên. Lựa chọn được ghi nhớ và áp dụng cho cả cửa sổ Cài đặt.
(Phần nội dung Zalo Web hiển thị theo cài đặt riêng của Zalo.)

### Trả lời tự động bằng AI

1. Bấm nút **Cài đặt** (bánh răng) ở thanh bên → mục **Kết nối AI** → chọn nhà cung cấp, dán API key,
   bấm **Lưu & kiểm tra**.
2. Mục **Kịch bản**: có sẵn kịch bản mẫu *"Mây Store"*. Sửa lại cho đúng shop của bạn, hoặc:
   - **Tải lên** file `.txt` / `.md`;
   - **Từ Google Docs/Sheets**: dán link tài liệu (xem bên dưới).

   Ô **Chat thử** cho phép thử kịch bản với AI mà không gửi gì lên Zalo.
3. Mục **Tài khoản** (hoặc chuột phải vào tài khoản → *AI trả lời tin nhắn*), chọn chế độ:
   - **Gợi ý**: AI soạn sẵn câu trả lời vào ô chat, bạn tự kiểm tra rồi bấm Enter. *Nên dùng trước.*
   - **Tự động gửi**: AI tự gửi.
4. Trong Zalo Web của từng tài khoản, **bật thông báo tin nhắn trên máy tính**. AI nhận tin mới
   qua các thông báo này.
5. **Khách chưa kết bạn** (tin nằm trong mục *"Tin nhắn từ người lạ"*): Zalo không phát thông báo cho
   loại tin này, nên ManyZ tự theo dõi mục đó (kiểm tra mỗi 5 giây), mở hội thoại mới, đọc tin khách
   gửi kể từ tin cuối của bạn rồi trả lời như bình thường. Tin đã xử lý được ghi nhớ nên không trả lời trùng.

| Biểu tượng | Ý nghĩa |
|---|---|
| Chấm **xanh lá** trên tài khoản | AI tự động gửi |
| Chấm **vàng** | AI gợi ý |
| Chấm **xám** | AI đang tạm dừng |
| Nút **Trả lời tự động** (biểu tượng bong bóng chat) sáng / mờ | Công tắc tổng: bấm để **tạm dừng ngay** AI ở mọi tài khoản |

**Nhà cung cấp AI**

| Lựa chọn | Chi phí | Ghi chú |
|---|---|---|
| **Google Gemini – Miễn phí** *(mặc định)* | 0đ | Giới hạn lượt/phút/ngày; Google có thể dùng dữ liệu để cải thiện dịch vụ |
| Google Gemini – Trả phí | Theo lượng dùng | Key từ dự án Google Cloud đã bật thanh toán |
| OpenAI (ChatGPT API) | Theo lượng dùng | Mặc định `gpt-4o-mini` |
| Anthropic Claude | Theo lượng dùng | Mặc định `claude-opus-5-5`, chọn model nhỏ hơn để tiết kiệm |
| Dịch vụ tương thích OpenAI | Tuỳ dịch vụ | DeepSeek, Groq, OpenRouter, xAI… (nhập Base URL) |

Nút **Tải danh sách** lấy danh sách model mới nhất từ nhà cung cấp. Với Claude, ManyZ bật
*server-side fallback* mặc định: nếu bộ lọc an toàn từ chối, Anthropic tự chuyển sang model dự phòng.

**Kịch bản từ Google Docs / Google Sheets**

1. Mở tài liệu → **Chia sẻ** → **Bất kỳ ai có đường liên kết** → quyền **Người xem** → sao chép link.
2. Trong ManyZ: **Kịch bản → Từ Google Docs/Sheets** → dán link, đặt tên.
3. ManyZ lưu một bản sao và **tự tải lại mỗi 10 phút** khi có tin nhắn (hoặc bấm **Tải lại**).
   Nếu Google lỗi, AI dùng bản sao gần nhất. Sửa nội dung trực tiếp trên Google.

Với Google Sheets, ManyZ đọc **trang tính có trong link** (tham số `gid`) và chuyển thành bảng cho AI.
Hỗ trợ các dạng link: link sao chép từ thanh địa chỉ hoặc nút Chia sẻ (kể cả dạng có `/u/0/`, `/u/1/`
khi trình duyệt đăng nhập nhiều tài khoản Google), link "Xuất bản lên web", và link Google Drive
(`drive.google.com/file/d/…`, `drive.google.com/open?id=…`). Nếu `gid` trong link không hợp lệ, ManyZ đọc
trang tính đầu tiên. Chưa hỗ trợ Google Slides, Forms, và file Word/Excel tải lên Drive (hãy chuyển sang
Google Docs/Sheets bằng *Tệp → Lưu dưới dạng Google Docs/Sheets*).

**Cách hoạt động:** khi có tin mới, ManyZ chờ ngẫu nhiên (mặc định 8–20 giây, để gom nhiều tin
liên tiếp) → gửi kịch bản + đoạn hội thoại cho AI → mở đúng hội thoại → giả lập gõ chữ → gửi.
Mọi hoạt động được ghi ở mục **Nhật ký**.

**Biện pháp an toàn có sẵn** (chỉnh ở mục *An toàn*):
- **Chỉ trả lời khi tài khoản có kịch bản** (bật sẵn): tài khoản chưa chọn kịch bản hoặc kịch bản trống thì AI
  không trả lời và không mở hội thoại; mục *Tài khoản* hiện cảnh báo cho tài khoản đó.
- **Chỉ trả lời đúng nội dung trong kịch bản** (bật sẵn): câu hỏi kịch bản không có thông tin (sản phẩm không có,
  kiến thức chung, chuyện ngoài lề…) thì AI không trả lời nội dung mà gửi câu chờ và báo cho bạn. Vẫn được chào hỏi ngắn.
- Chỉ trả lời người **nhắn tới trước**, mặc định **không trả lời trong nhóm**.
- Giới hạn số tin mỗi giờ cho mỗi tài khoản và cho mỗi khách.
- **Không gửi** nếu không xác minh được đúng hội thoại, hoặc ô chat đang có tin nháp của bạn.
- Tạm dừng AI ở tài khoản bạn đang mở để bạn tự trả lời.
- Câu hỏi ngoài kịch bản hoặc khách phàn nàn: AI gửi câu chờ và **báo cho bạn** bằng thông báo Windows.
- Nếu khách hỏi có phải bot không, AI không chối mà nói là trợ lý tự động của shop.

> ⚠ **Rủi ro:** tự động trả lời trên tài khoản Zalo **cá nhân** có thể vi phạm điều khoản của Zalo
> và khiến tài khoản bị khoá. Hãy thử trên tài khoản phụ, bắt đầu bằng chế độ *Gợi ý*. Muốn tự động
> hoàn toàn và an toàn lâu dài, hãy dùng **Zalo Official Account** (có API chính thức).

**Giới hạn đã biết:**
- Zalo Web có thể đổi giao diện bất cứ lúc nào. ManyZ không dựa vào tên class CSS mà dựa vào vị trí
  và nội dung hiển thị, nhưng vẫn có thể cần cập nhật. Khi gặp lỗi, xem mục *Nhật ký*.
- ManyZ chỉ quét mục người lạ khi tài khoản đó bật AI và bạn không đang mở tài khoản đó (nếu đang mở thì hoãn, tự quét lại sau 60 giây). Mở hội thoại để đọc sẽ đánh dấu tin là đã đọc.
- Khách được nhận diện theo **tên hiển thị**. Hai khách trùng tên sẽ dùng chung lịch sử hội thoại.
- Lịch sử hội thoại AI nhớ chỉ gồm các tin từ lúc mở ManyZ, không đọc tin cũ.
- Tin nhóm được nhận diện theo dạng *"Tên: nội dung"* trong thông báo, có thể nhầm đôi khi.
- Gói Gemini miễn phí giới hạn số lượt mỗi phút/ngày. Khi hết lượt, AI dừng và báo cho bạn.
- Dịch vụ trả phí tính tiền theo độ dài kịch bản + hội thoại mỗi lần trả lời: kịch bản càng dài càng tốn.

Dữ liệu AI nằm trong thư mục dữ liệu (xem bảng trên): `ai-settings.json` (API key được mã hoá),
thư mục `scripts\` (kịch bản), `ai-log.jsonl` (nhật ký).

Số tài khoản trên máy tính **không giới hạn** (mỗi tài khoản tốn khoảng 150–300 MB RAM).
Các tài khoản giữ đăng nhập sau khi tắt mở lại.

---

## Lưu ý & giới hạn

- Zalo giới hạn số thiết bị/phiên Zalo Web đăng nhập cùng lúc cho **mỗi tài khoản**; ManyZ
  không vượt qua được giới hạn đó (và không nên).
- Gọi video/thoại trên Zalo Web có thể bị Zalo giới hạn tuỳ thời điểm.
- Hãy tuân thủ [Điều khoản sử dụng của Zalo](https://zalo.me/zalo/dieu-khoan). Không dùng ManyZ
  để spam, quấy rối hay tự động hoá gửi tin nhắn hàng loạt — tài khoản có thể bị khoá.
- ManyZ là dự án độc lập, không liên kết với VNG / Zalo.
