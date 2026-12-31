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
