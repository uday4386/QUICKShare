-- Raise text payload limit for large SAP / XML / IDoc pastes
alter table public.shares
  drop constraint if exists shares_text_length;

alter table public.shares
  add constraint shares_text_length
  check (text_content is null or char_length(text_content) <= 2000000);
