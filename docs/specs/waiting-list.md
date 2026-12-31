# Đặc tả tính năng: Danh sách chờ khi phòng đã kín (`waiting-list`)

## 1. Vấn đề

Khi một phòng họp đã có lịch đặt trong khung giờ người dùng muốn đặt, hiện tại ứng dụng `Đặt phòng họp` chỉ báo lỗi xung đột (`409`) và người dùng phải tự canh lại xem khi nào có người hủy.

Tính năng **danh sách chờ** cho phép người dùng xếp hàng chờ cho khung giờ đang kín; khi có lịch được hủy, hệ thống tự động chuyển lượt cho người chờ phù hợp đầu tiên mà vẫn đảm bảo tuyệt đối không có hai lịch `Đã đặt` chồng giờ và không mất lịch sử.

---

## 2. Các quyết định sản phẩm cho điểm mơ hồ

| Điểm mơ hồ | Quyết định | Lý do |
|---|---|---|
| **Ai tới lượt trước?** | **FIFO** — ai vào danh sách chờ trước (`id` nhỏ hơn) thì được xét trước. Thứ tự lưu trong CSDL nên giữ nguyên khi tải lại trang. | Công bằng, dễ hiểu, dễ kiểm chứng, không cần ưu tiên theo vai trò. |
| **Tự đặt hay chỉ báo?** | **Tự động đặt (`booked`)** ngay khi có người hủy lịch trong cùng giao dịch (`BEGIN`/`COMMIT`). Dòng chờ đổi trạng thái sang `promoted` kèm `promoted_booking_id`. | Đúng ý "có người hủy thì tới lượt", không cần đăng nhập/thông báo email/push ngoài phạm vi starter app. |
| **Trùng một phần giờ thì sao?** | Xét các yêu cầu `waiting` cùng `(room_id, date)` có giao giờ với lịch vừa hủy. Kiểm tra lại toàn bộ lịch `booked` hiện có: nếu **không chồng giờ với bất kỳ lịch `booked` nào** thì tự đặt cho người đó; nếu vẫn còn kẹt bởi lịch `booked` khác thì **giữ nguyên `waiting`** và xét người tiếp theo. Một lịch hủy dài có thể nhường chỗ cho nhiều người chờ ngắn không chồng nhau. | Bảo toàn tuyệt đối quy tắc "không bao giờ có hai lịch `Đã đặt` chồng giờ". |
| **Lịch lặp thì sao?** | **Không đưa cả chuỗi lặp vào danh sách chờ** (giữ nguyên luồng `Đặt các tuần còn trống` / `Hủy thao tác`). Khi **hủy** một hoặc nhiều buổi trong chuỗi lặp (`single` hoặc `following`), từng buổi bị hủy đều kích hoạt xét danh sách chờ cho đúng `(room_id, date)` của buổi đó. | Giữ phạm vi gọn, tránh trạng thái nửa chờ nửa đặt phức tạp. |
| **Người chờ đã bỏ thì sao?** | Cho phép rời hàng chờ bằng cách đổi trạng thái sang `cancelled` (**không xóa dòng** để giữ lịch sử). Khi có người hủy lịch, các dòng chờ đã `cancelled` bị bỏ qua và lượt chuyển cho người `waiting` kế tiếp. | Đảm bảo không mất lịch sử và hàng chờ không bị tắc. |

---

## 3. Phạm vi

### Làm (In-scope)
- Bảng CSDL `waitlist` (`id`, `room_id`, `owner`, `title`, `date`, `start_time`, `end_time`, `status`, `promoted_booking_id`, `created_at`).
- API:
  - `GET /api/waitlist` (lọc tùy chọn theo `owner`, `roomId`, `date`). Trả về kèm `roomName` và `position` (thứ tự chờ hiện tại trong nhóm cùng `roomId`, `date` và đang `waiting`).
  - `POST /api/waitlist`: thêm vào hàng chờ. Chỉ chấp nhận khi khung giờ đó **thực sự đang có lịch `booked` chồng giờ** (nếu phòng đang trống trả `409` hướng dẫn đặt trực tiếp).
  - `PATCH /api/waitlist/:id/cancel` (hoặc `POST`): rời hàng chờ, chỉ đổi `status` sang `'cancelled'` (không xóa dòng).
- Tự động đôn từ `waiting` → `booked` khi gọi `PATCH /api/bookings/:id/cancel` (cả `scope: 'single'` lẫn `scope: 'following'`), trả thêm trường `promotedBookings` trong JSON response.
- Giao diện tuân thủ `AGENTS.md` (giữ nguyên **3 mục điều hướng**, màu `#b3121b`, ngày `DD/MM/YYYY`, dạng card không dùng `<table>`):
  - Màn **`Đặt phòng`**: khi đặt đơn lẻ bị trùng (`409`, không phải `partialConflict`), hiện thông báo và nút **`Vào danh sách chờ`**.
  - Màn **`Lịch của tôi`**: thêm khu vực **`Danh sách chờ của tôi`** (dạng card) hiển thị tiêu đề, phòng, `DD/MM/YYYY · HH:MM–HH:MM`, nhãn trạng thái (`Đang chờ`, `Đã tới lượt`, `Đã rời hàng chờ`), `Vị trí #N` khi đang chờ, và nút **`Rời hàng chờ`** có hộp thoại xác nhận bằng tiếng Việt.

### Không làm (Out-of-scope)
- Không gửi email/SMS/push notification khi tới lượt.
- Không có thời hạn xác nhận (TTL) hay cơ chế giữ chỗ tạm thời cho người tới lượt.
- Không hỗ trợ đăng ký hàng chờ cho chuỗi lịch lặp nhiều tuần cùng lúc.
- Không hỗ trợ ưu tiên/sắp xếp lại thứ tự chờ thủ công (VIP, quản trị viên).
- Không thêm màn hình điều hướng thứ 4 (tuân thủ `AGENTS.md`: chỉ 3 màn hình).
- Không thêm đăng nhập, phân quyền hay quản lý phòng họp.

---

## 4. Kế hoạch TDD theo lô (có điểm dừng)

| Lô | Nội dung | Đỏ → Xanh | Điểm dừng | Lý do đặt điểm dừng |
|---|---|---|---|---|
| **Lô 1** | CSDL `waitlist` + `POST /api/waitlist` + `GET /api/waitlist` + `PATCH /api/waitlist/:id/cancel` | Viết `tests/waitlist.test.js` (Lô 1) → chạy đỏ → commit test → viết code → chạy xanh → kiểm 4 việc → commit | **Điểm dừng 1** | Chốt mô hình dữ liệu, định dạng JSON và thứ tự FIFO trước khi gắn vào luồng hủy lịch. |
| **Lô 2** | Tự động chuyển `waiting` → `booked` khi hủy lịch (`single` và `following`), giữ quy tắc không chồng giờ, bỏ qua người chờ bị kẹt một phần hoặc đã rời hàng | Thêm test Lô 2 vào `tests/waitlist.test.js` → chạy đỏ → commit test → viết code → chạy xanh → kiểm 4 việc → commit | **Điểm dừng 2** | Đây là logic nghiệp vụ nhạy cảm nhất (transaction, chống chồng giờ, trùng một phần giờ, hủy chuỗi lặp). |
| **Lô 3** | Giao diện `BookingForm.jsx` (nút `Vào danh sách chờ`) + `MyBookingsView.jsx` (danh sách chờ + xác nhận `Rời hàng chờ`) + `styles.css` | Build `vite build`, mở trình duyệt kiểm tra đủ tiêu chí nghiệm thu, chụp ảnh màn hình, kiểm 4 việc → commit | **Điểm dừng 3** | Kiểm chứng trải nghiệm thực tế trên web, tuân thủ `AGENTS.md` và không lỗi tải lại trang. |
| **Kiểm tra đột biến** | Tạm làm hỏng kiểm tra chồng giờ (`clashStmt`) ở bước chuyển chờ → đặt | Chạy `npm test` → xác nhận test **phải đỏ** → khôi phục code gốc → chạy xanh lại | **Điểm dừng 4** | Chứng minh bộ test thực sự bắt được lỗi chồng giờ khi đôn hàng chờ. |

---

## 5. Tiêu chí nghiệm thu kiểm được trên web

1. **Xếp hàng khi phòng kín:** Đặt sẵn 1 lịch `09:00–10:00` cho `Phòng Sen` ngày `16/12/2026`. Thử đặt lại khung giờ trùng → hiện nút **`Vào danh sách chờ`**. Bấm nút → báo đã vào danh sách chờ kèm thứ tự `#1`.
2. **Giữ thứ tự khi tải lại trang:** Sang **`Lịch của tôi`** → thấy thẻ chờ trạng thái **`Đang chờ`**, **`Vị trí #1`**, ngày dạng `16/12/2026`. Tải lại trang vẫn còn nguyên thẻ và vị trí.
3. **Rời hàng chờ có xác nhận:** Bấm **`Rời hàng chờ`** → hiện hộp thoại tiếng Việt → bấm **`Quay lại`** thì vẫn **`Đang chờ`**; bấm xác nhận thì đổi sang **`Đã rời hàng chờ`** (không xóa thẻ, tải lại vẫn còn).
4. **Tự chuyển lượt khi hủy lịch:** Người A đang có lịch `booked`; người B ở `Vị trí #1`, người C ở `Vị trí #2`. Khi hủy lịch của A, lịch của B tự động trở thành **`Đã đặt`**, thẻ chờ của B đổi sang **`Đã tới lượt`**, còn C vẫn **`Đang chờ`** ở `Vị trí #1`.
5. **Không mất lịch sử & không chồng giờ:** Tải lại trang sau khi hủy vẫn thấy thẻ **`Đã hủy`** của A và thẻ **`Đã đặt`** của B; trong cùng phòng và khung giờ không bao giờ có 2 lịch `Đã đặt` chồng nhau.
6. **Tuân thủ giao diện:** Giữ 3 mục điều hướng (`Đặt phòng`, `Phòng họp`, `Lịch của tôi`), màu `#b3121b`, ngày `DD/MM/YYYY`, dạng card không dùng `<table>`.
