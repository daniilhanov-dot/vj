-- Этап 2 / исправление: серверная роль service_role (конвейер tenant:*, будущие Edge Functions)
-- должна иметь явные права на таблицы public. Клиентские роли anon/authenticated не затрагиваются.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Чтобы новые таблицы и функции из следующих миграций тоже были доступны service_role.
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
