-- Session registration treats WhatsApp as optional for residents and guests.
-- Keep the column constraint aligned with the form and RPC payload.
alter table public.class_session_guests
  alter column whatsapp drop not null;

alter table public.class_session_guests
  drop constraint if exists class_session_guests_whatsapp_check;

alter table public.class_session_guests
  add constraint class_session_guests_whatsapp_check
  check (whatsapp is null or char_length(whatsapp) between 9 and 16);
