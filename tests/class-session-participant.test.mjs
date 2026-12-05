import test from "node:test";
import assert from "node:assert/strict";
import { mapSessionJoinError, resolveParticipant } from "../src/lib/class-session-participant.ts";

test("tamu tetap memakai kunci pendaftaran yang sama", () => {
  assert.deepEqual(resolveParticipant(null, { displayName: "Nia", guestRegistrationId: "reg-1" }), {
    kind: "guest", participantType: "guest", participantKey: "guest:reg-1", displayName: "Nia", userId: null, isStaff: false, isAccount: false,
  });
});

test("akun reguler memakai auth user id dan key yang diterima RPC", () => {
  const person = resolveParticipant({ id: "auth-1", authUserId: "auth-1", role: "peserta", origin: "luar_belum_aktif", name: "Nia" });
  assert.equal(person.kind, "regular");
  assert.equal(person.participantKey, "luar_belum_aktif:auth-1");
  assert.equal(person.userId, "auth-1");
});

test("warga Kode Akses dibedakan per nama dan token perangkat", () => {
  const session = { id: "shared-rw-code", role: "peserta", origin: "warga_kode", name: "Kode Warga RW 06", participantDeviceToken: "device-a" };
  const person = resolveParticipant(session, { displayName: "Sari Wulandari" });
  const otherDevice = resolveParticipant({ ...session, participantDeviceToken: "device-b" }, { displayName: "Sari Wulandari" });
  assert.equal(person.kind, "warga_kode");
  assert.equal(person.participantKey, "warga_kode:sari-wulandari:device-a");
  assert.notEqual(person.participantKey, otherDevice.participantKey);
});

test("warga yang menjadi akun permanen berpindah ke auth user id dan membawa kunci lama", () => {
  const person = resolveParticipant({ id: "shared-rw-code", authUserId: "auth-2", email: "warga@example.test", role: "peserta", origin: "warga_kode", name: "Sari Wulandari", wargaLegacyParticipantName: "Sari Wulandari", wargaLegacyParticipantDeviceToken: "device-a" });
  assert.equal(person.kind, "warga_akun_permanen");
  assert.equal(person.participantKey, "warga_akun_permanen:auth-2");
  assert.equal(person.legacyParticipantKey, "warga_kode:sari-wulandari:device-a");
  assert.equal(person.participantType, "resident");
});

test("pengurus dan tutor tidak diperlakukan sebagai peserta", () => {
  for (const role of ["pengurus", "tutor"]) {
    const person = resolveParticipant({ id: "staff-1", role, origin: role === "tutor" ? "tutor" : "admin", name: "Admin" });
    assert.equal(person.kind, "pengurus");
    assert.equal(person.isStaff, true);
  }
});

test("sesi ditutup memberi pesan spesifik; exception RPC umum dipetakan", async (t) => {
  assert.deepEqual(mapSessionJoinError("P0001", "SESSION_CLOSED"), { status: 410, message: "Sesi sudah ditutup." });
  await t.test("belum dimulai", () => assert.equal(mapSessionJoinError("P0001", "SESSION_NOT_STARTED").message, "Sesi belum dimulai."));
  await t.test("kuota", () => assert.equal(mapSessionJoinError("P0001", "SESSION_FULL").message, "Kuota sesi penuh."));
  await t.test("peserta tidak valid", () => assert.equal(mapSessionJoinError("P0001", "INVALID_PARTICIPANT").message, "Data peserta tidak valid."));
  await t.test("duplikat peserta", () => assert.equal(mapSessionJoinError("23505", "class_session_guests_session_participant_unique").message, "Anda sudah tercatat di sesi ini."));
});
