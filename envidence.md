# Evidence — Bài tập sáng tạo: Danh sách chờ khi phòng đã kín (`waiting-list`)

- **Dự án:** `starter-booking-app`
- **Ngày thực hiện:** `2026-12-31` (`+07:00`)
- **Đặc tả & kế hoạch TDD:** `docs/specs/waiting-list.md`

---

## 1. Các quyết định cho yêu cầu mơ hồ

| Điểm mơ hồ | Quyết định | Lý do |
|---|---|---|
| **Ai tới lượt trước?** | **FIFO** theo thứ tự đăng ký (`id ASC`). Thứ tự lưu trong CSDL nên giữ nguyên khi tải lại trang. | Công bằng, dễ hiểu, dễ kiểm chứng. |
| **Tự đặt hay chỉ báo?** | **Tự động đặt (`booked`)** ngay khi hủy lịch trong cùng transaction `BEGIN`/`COMMIT`; dòng chờ chuyển sang `promoted` kèm `promoted_booking_id`. | Đúng ý "có người hủy thì tới lượt", không cần email/push. |
| **Trùng một phần giờ?** | Chỉ xét người chờ giao giờ với lịch vừa hủy và **kiểm tra lại toàn bộ lịch `booked`**. Nếu còn kẹt bởi lịch `booked` khác thì **giữ `waiting`** và xét người tiếp theo; lịch hủy dài có thể mở chỗ cho nhiều người chờ ngắn không chồng nhau. | Tuyệt đối không có hai lịch `Đã đặt` chồng giờ. |
| **Lịch lặp?** | Không đưa cả chuỗi lặp vào hàng chờ. Khi hủy lịch lặp (`single` hoặc `following`), từng buổi bị hủy đều kích hoạt xét hàng chờ của đúng `(room_id, date)`. | Gọn phạm vi, vẫn nhất quán khi hủy chuỗi. |
| **Người chờ đã bỏ?** | Đổi `status = 'cancelled'` (**không xóa dòng** để giữ lịch sử); bị bỏ qua khi xét lượt. | Không mất lịch sử, hàng chờ không tắc. |

---

## 2. Lịch sử Git theo từng lô TDD

```text
fc797bd feat(waitlist): implement batch 3 UI for booking waitlist
1567c3c feat(waitlist): implement batch 2 auto-promote on booking cancel
74972ac test(waitlist): add red tests for batch 2 (auto-promote on cancel)
f6ab920 feat(waitlist): implement batch 1 table and waitlist CRUD API
5c3c151 test(waitlist): add red tests for batch 1 (CRUD & FIFO)
04aaa08 docs: add waiting-list spec and TDD plan
846c93f chore: baseline starter-booking-app
```

---

## 3. Kết quả TDD từng lô

### Baseline (`846c93f`)
- `npm test`: **8/8 xanh** (`250.0ms`).

### Lô 1 — CSDL `waitlist` & API (`POST/GET /api/waitlist`, `PATCH /api/waitlist/:id/cancel`)
- **Bước đỏ (`5c3c151`):** `node --test tests/waitlist.test.js` → **1 pass, 4 fail** (404 do chưa có endpoint; riêng `L1.5` trả 404 nên pass).
- **Bước xanh (`f6ab920`):** `npm test` → **13/13 xanh** (`662.0ms`).
- **Điểm dừng 1 (kiểm 4 việc):** Test xanh 13/13; không xóa dữ liệu (`cancelled`); thứ tự FIFO lưu DB; không ảnh hưởng code cũ.

### Lô 2 — Hủy lịch tự động chuyển từ chờ sang đặt (`single` & `following`)
- **Bước đỏ (`74972ac`):** `node --test tests/waitlist.test.js` → **5 pass, 5 fail** (`L2.1`–`L2.5` đỏ do `promotedBookings` chưa tồn tại).
- **Bước xanh (`1567c3c`):** `npm test` → **18/18 xanh** (`1319.6ms`).
- **Điểm dừng 2 (kiểm 4 việc):** Toàn bộ logic nằm trong SQLite transaction; có kiểm tra `hasBookingClash` chống chồng giờ; giữ nguyên lịch sử (`bookings` và `waitlist`); hỗ trợ cả hủy 1 buổi lẫn `following`.

### Lô 3 — Giao diện web (`src/BookingForm.jsx`, `src/MyBookingsView.jsx`, `src/styles.css`)
- **Build (`fc797bd`):** `npm run build` thành công (`404ms`, `dist/index.html`, CSS `5.63 kB`, JS `201.68 kB`).
- **Test hồi quy:** `npm test` → **18/18 xanh** (`1266.2ms`).
- **Tuân thủ `AGENTS.md`:** Giữ nguyên **3 mục điều hướng** (`Đặt phòng`, `Phòng họp`, `Lịch của tôi`), màu chủ đạo `#b3121b`, ngày `DD/MM/YYYY`, dạng card (không dùng `<table>`).
- **Trạng thái kiểm thử trình duyệt (agent):**
  - Server đang chạy sẵn tại `http://localhost:5191`.
  - **Chưa chụp được ảnh màn hình tự động** do Chrome trên máy chưa bật remote debugging:
    `Could not find DevToolsActivePort for chrome at C:\Users\Pc\AppData\Local\Google\Chrome\User Data\DevToolsActivePort (ENOENT)`.
  - **Cách chạy lại bước kiểm thử trình duyệt:** Mở `chrome://inspect/#remote-debugging` trong Google Chrome để bật remote debugging, sau đó kiểm tra lại trực tiếp hoặc yêu cầu agent chạy lại trên `http://localhost:5191/`.

---

## 4. Kiểm tra đột biến quy tắc "không chồng giờ"

Tạm vô hiệu hóa dòng `if (clash) continue;` trong `promoteWaitlistForSlot` (`server/index.js`):

```text
✖ L2.1: hủy lịch thì tự đặt cho người chờ FIFO đầu tiên, không mất lịch sử (87.2991ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  2 !== 1

✖ L2.3: trùng một phần giờ thì giữ nguyên chờ, tuyệt đối không tạo lịch chồng giờ (136.5579ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  2 !== 1

ℹ tests 10
ℹ pass 8
ℹ fail 2
```

**Kết luận:** Bộ test **bắt được ngay** lỗi chồng giờ (`L2.1` đôn cả 2 người chờ cùng khung giờ; `L2.3` đôn cả người chờ bị kẹt một phần giờ với lịch khác).

### Sau khi khôi phục code gốc

```text
> test
> node --test

✔ đặt được một lịch hợp lệ (97.4345ms)
✔ giờ kết thúc không sau giờ bắt đầu thì bị từ chối (1.5961ms)
✔ đặt chồng giờ cùng phòng bị từ chối (4.173ms)
✔ hai lịch liền kề đều được nhận (4.8127ms)
✔ chuỗi lặp trùng một tuần thì báo ngày trùng, chưa lưu gì (5.5195ms)
✔ đặt lặp 3 tuần tạo đúng 3 buổi cách nhau 7 ngày (2.9323ms)
✔ hủy lịch chỉ đổi trạng thái, không xóa dòng (6.4717ms)
✔ hủy lịch không tồn tại trả 404 (1.1142ms)
✔ L1.1: phòng đang trống thì từ chối vào danh sách chờ (409) (114.9549ms)
✔ L1.2: dữ liệu không hợp lệ khi vào danh sách chờ bị từ chối (400) (136.2049ms)
✔ L1.3: xếp hàng khi phòng kín theo thứ tự FIFO và lọc được qua GET (80.6542ms)
✔ L1.4: rời hàng chờ chỉ đổi trạng thái sang cancelled và cập nhật vị trí người sau (141.7723ms)
✔ L1.5: rời hàng chờ không tồn tại trả 404 (129.5893ms)
✔ L2.1: hủy lịch thì tự đặt cho người chờ FIFO đầu tiên, không mất lịch sử (88.587ms)
✔ L2.2: người chờ đầu tiên đã rời hàng chờ thì nhường lượt cho người kế tiếp (142.4488ms)
✔ L2.3: trùng một phần giờ thì giữ nguyên chờ, tuyệt đối không tạo lịch chồng giờ (141.5052ms)
✔ L2.4: hủy một lịch dài có thể chuyển lượt cho nhiều người chờ ngắn không chồng nhau (87.8847ms)
✔ L2.5: hủy chuỗi lặp (following) kích hoạt xét hàng chờ ở tất cả các buổi bị hủy (140.7743ms)
ℹ tests 18
ℹ suites 0
ℹ pass 18
ℹ fail 0
ℹ duration_ms 1275.132
```

---

## 5. Checklist tự bấm lại trên trình duyệt (`http://localhost:5191`)

1. Tại **`Đặt phòng`**, đặt `Phòng Sen`, ngày `16/12/2026`, `09:00–10:00`, nội dung `Họp gốc A` → báo `Đã đặt phòng`.
2. Đặt lại cùng phòng/ngày/giờ với nội dung `Chờ lượt B` → hiện lỗi trùng và nút **`Vào danh sách chờ`**. Bấm nút → báo `Đã vào danh sách chờ (vị trí #1)`.
3. Sang **`Lịch của tôi`**: thấy `Họp gốc A` (`Đã đặt`) và mục **`Danh sách chờ của tôi`** có `Chờ lượt B` (`Đang chờ`, `Vị trí #1`). Tải lại trang (F5) vẫn giữ nguyên.
4. Bấm **`Rời hàng chờ`** → hiện hộp thoại xác nhận tiếng Việt → bấm **`Quay lại`** → vẫn `Đang chờ`.
5. Bấm **`Hủy lịch`** trên `Họp gốc A` → **`Xác nhận hủy`** → thấy thông báo tự động chuyển lượt, `Họp gốc A` thành `Đã hủy` (không mất), `Chờ lượt B` thành `Đã đặt` và trong danh sách chờ là `Đã tới lượt`. Tải lại trang vẫn giữ nguyên.
