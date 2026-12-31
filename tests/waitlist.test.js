import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {startTestServer} from './support/app-server.js';

let app;
beforeEach(async () => { app = await startTestServer(); });
afterEach(async () => { await app.stop(); });

const joinWaitlist = (overrides = {}) => app.api('/api/waitlist', 'POST', {
  roomId: 1, owner: 'Nam', title: 'Chờ họp', date: '2099-07-01', startTime: '09:00', endTime: '10:00', ...overrides,
});

const listWaitlist = async (query = '') => (await app.api(`/api/waitlist${query}`)).body;

// --- Lô 1: CSDL & API xếp hàng chờ ---

test('L1.1: phòng đang trống thì từ chối vào danh sách chờ (409)', async () => {
  const response = await joinWaitlist({title: 'Chờ khi trống'});
  assert.equal(response.status, 409);
});

test('L1.2: dữ liệu không hợp lệ khi vào danh sách chờ bị từ chối (400)', async () => {
  assert.equal((await app.book({date: '2099-07-01', title: 'Đã kín'})).status, 201);
  assert.equal((await joinWaitlist({title: ''})).status, 400);
  assert.equal((await joinWaitlist({startTime: '10:00', endTime: '10:00'})).status, 400);
});

test('L1.3: xếp hàng khi phòng kín theo thứ tự FIFO và lọc được qua GET', async () => {
  assert.equal((await app.book({date: '2099-07-01', owner: 'An', title: 'Họp gốc'})).status, 201);

  const first = await joinWaitlist({owner: 'Bình', title: 'Chờ 1'});
  const second = await joinWaitlist({owner: 'Chi', title: 'Chờ 2'});

  assert.equal(first.status, 201);
  assert.equal(first.body.position, 1);
  assert.equal(first.body.status, 'waiting');
  assert.equal(second.status, 201);
  assert.equal(second.body.position, 2);

  const all = await listWaitlist('?roomId=1&date=2099-07-01');
  assert.deepEqual(all.map((item) => [item.owner, item.position, item.status]), [
    ['Bình', 1, 'waiting'],
    ['Chi', 2, 'waiting'],
  ]);

  const onlyChi = await listWaitlist('?owner=Chi');
  assert.equal(onlyChi.length, 1);
  assert.equal(onlyChi[0].title, 'Chờ 2');
});

test('L1.4: rời hàng chờ chỉ đổi trạng thái sang cancelled và cập nhật vị trí người sau', async () => {
  assert.equal((await app.book({date: '2099-07-01', owner: 'An', title: 'Họp gốc'})).status, 201);
  const first = await joinWaitlist({owner: 'Bình', title: 'Chờ 1'});
  await joinWaitlist({owner: 'Chi', title: 'Chờ 2'});

  const cancelRes = await app.api(`/api/waitlist/${first.body.id}/cancel`, 'PATCH');
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.body.status, 'cancelled');

  const all = await listWaitlist('?roomId=1&date=2099-07-01');
  assert.equal(all.length, 2); // không xóa dòng
  assert.deepEqual(all.map((item) => [item.owner, item.status, item.position]), [
    ['Bình', 'cancelled', null],
    ['Chi', 'waiting', 1],
  ]);
});

test('L1.5: rời hàng chờ không tồn tại trả 404', async () => {
  const response = await app.api('/api/waitlist/999999/cancel', 'PATCH');
  assert.equal(response.status, 404);
});

// --- Lô 2: Hủy lịch tự động chuyển từ chờ sang đặt ---

test('L2.1: hủy lịch thì tự đặt cho người chờ FIFO đầu tiên, không mất lịch sử', async () => {
  assert.equal((await app.book({date: '2099-07-02', owner: 'An', title: 'Lịch An'})).status, 201);
  const anBooking = (await app.listBookings()).find((item) => item.title === 'Lịch An');

  const wB = await joinWaitlist({date: '2099-07-02', owner: 'Bình', title: 'Lịch Bình'});
  const wC = await joinWaitlist({date: '2099-07-02', owner: 'Chi', title: 'Lịch Chi'});

  const cancelRes = await app.api(`/api/bookings/${anBooking.id}/cancel`, 'PATCH', {scope: 'single'});
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.body.promotedBookings.length, 1);
  assert.equal(cancelRes.body.promotedBookings[0].owner, 'Bình');

  const bookings = (await app.listBookings()).filter((item) => item.date === '2099-07-02');
  assert.deepEqual(bookings.map((item) => [item.owner, item.status]), [
    ['An', 'cancelled'],
    ['Bình', 'booked'],
  ]);

  const wl = await listWaitlist('?roomId=1&date=2099-07-02');
  assert.deepEqual(wl.map((item) => [item.id, item.status, item.position]), [
    [wB.body.id, 'promoted', null],
    [wC.body.id, 'waiting', 1],
  ]);
});

test('L2.2: người chờ đầu tiên đã rời hàng chờ thì nhường lượt cho người kế tiếp', async () => {
  assert.equal((await app.book({date: '2099-07-03', owner: 'An', title: 'Lịch An'})).status, 201);
  const anBooking = (await app.listBookings()).find((item) => item.title === 'Lịch An');

  const wB = await joinWaitlist({date: '2099-07-03', owner: 'Bình', title: 'Chờ Bình'});
  const wC = await joinWaitlist({date: '2099-07-03', owner: 'Chi', title: 'Chờ Chi'});
  assert.equal((await app.api(`/api/waitlist/${wB.body.id}/cancel`, 'PATCH')).status, 200);

  const cancelRes = await app.api(`/api/bookings/${anBooking.id}/cancel`, 'PATCH', {scope: 'single'});
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.body.promotedBookings.length, 1);
  assert.equal(cancelRes.body.promotedBookings[0].owner, 'Chi');

  const wl = await listWaitlist('?roomId=1&date=2099-07-03');
  assert.deepEqual(wl.map((item) => [item.id, item.status]), [
    [wB.body.id, 'cancelled'],
    [wC.body.id, 'promoted'],
  ]);
});

test('L2.3: trùng một phần giờ thì giữ nguyên chờ, tuyệt đối không tạo lịch chồng giờ', async () => {
  assert.equal((await app.book({date: '2099-07-04', owner: 'An', title: 'A', startTime: '09:00', endTime: '10:00'})).status, 201);
  assert.equal((await app.book({date: '2099-07-04', owner: 'Dũng', title: 'D', startTime: '10:00', endTime: '11:00'})).status, 201);
  const anBooking = (await app.listBookings()).find((item) => item.title === 'A');

  const wB = await joinWaitlist({date: '2099-07-04', owner: 'Bình', title: 'B', startTime: '09:30', endTime: '10:30'});
  const wC = await joinWaitlist({date: '2099-07-04', owner: 'Chi', title: 'C', startTime: '09:00', endTime: '10:00'});

  const cancelRes = await app.api(`/api/bookings/${anBooking.id}/cancel`, 'PATCH', {scope: 'single'});
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.body.promotedBookings.length, 1);
  assert.equal(cancelRes.body.promotedBookings[0].owner, 'Chi');

  const activeBookings = (await app.listBookings()).filter((item) => item.date === '2099-07-04' && item.status === 'booked');
  assert.equal(activeBookings.length, 2);
  // Kiểm tra bất biến không chồng giờ giữa mọi cặp lịch booked
  for (let i = 0; i < activeBookings.length; i++) {
    for (let j = i + 1; j < activeBookings.length; j++) {
      const x = activeBookings[i];
      const y = activeBookings[j];
      const overlap = x.roomId === y.roomId && x.date === y.date && x.startTime < y.endTime && x.endTime > y.startTime;
      assert.equal(overlap, false, `Phát hiện chồng giờ giữa ${x.title} và ${y.title}`);
    }
  }

  const wl = await listWaitlist('?roomId=1&date=2099-07-04');
  assert.deepEqual(wl.map((item) => [item.id, item.status]), [
    [wB.body.id, 'waiting'],
    [wC.body.id, 'promoted'],
  ]);
});

test('L2.4: hủy một lịch dài có thể chuyển lượt cho nhiều người chờ ngắn không chồng nhau', async () => {
  assert.equal((await app.book({date: '2099-07-05', owner: 'An', title: 'A dài', startTime: '09:00', endTime: '11:00'})).status, 201);
  const anBooking = (await app.listBookings()).find((item) => item.title === 'A dài');

  await joinWaitlist({date: '2099-07-05', owner: 'Bình', title: 'B', startTime: '09:00', endTime: '10:00'});
  await joinWaitlist({date: '2099-07-05', owner: 'Chi', title: 'C', startTime: '10:00', endTime: '11:00'});

  const cancelRes = await app.api(`/api/bookings/${anBooking.id}/cancel`, 'PATCH', {scope: 'single'});
  assert.equal(cancelRes.status, 200);
  assert.deepEqual(cancelRes.body.promotedBookings.map((item) => item.owner), ['Bình', 'Chi']);
});

test('L2.5: hủy chuỗi lặp (following) kích hoạt xét hàng chờ ở tất cả các buổi bị hủy', async () => {
  assert.equal((await app.book({date: '2099-08-01', owner: 'An', title: 'Chuỗi An', repeatWeekly: true, weeks: 2})).status, 201);
  const firstWeek = (await app.listBookings()).find((item) => item.title === 'Chuỗi An' && item.date === '2099-08-01');

  await joinWaitlist({date: '2099-08-01', owner: 'Bình', title: 'Chờ tuần 1'});
  await joinWaitlist({date: '2099-08-08', owner: 'Chi', title: 'Chờ tuần 2'});

  const cancelRes = await app.api(`/api/bookings/${firstWeek.id}/cancel`, 'PATCH', {scope: 'following'});
  assert.equal(cancelRes.status, 200);
  assert.deepEqual(cancelRes.body.promotedBookings.map((item) => [item.date, item.owner]), [
    ['2099-08-01', 'Bình'],
    ['2099-08-08', 'Chi'],
  ]);
});
