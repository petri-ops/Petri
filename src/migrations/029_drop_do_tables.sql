-- item 94：领域包重构 — 拆除 do-* 旁路（forward migration 029）
--
-- 背景：
-- - 历史迁移文件（025_domain_knowledge.sql / 027_do_coaching.sql）严禁修改，保持完整可重放。
-- - 先 DROP 025 建立的 append-only 触发器，再清理 5 张 do_* 旁路表。
--
-- 约束：
-- - 不含 BEGIN/COMMIT：migration-runner 已把本文件包在 db.transaction 内。
-- - 不使用 INSERT OR REPLACE / PRAGMA / AUTOINCREMENT。

DROP TRIGGER IF EXISTS do_knowledge_cards_append_only_update;
DROP TRIGGER IF EXISTS do_knowledge_cards_append_only_delete;
DROP TRIGGER IF EXISTS do_citation_records_append_only_update;
DROP TRIGGER IF EXISTS do_citation_records_append_only_delete;

DROP TABLE IF EXISTS do_competence_profiles;
DROP TABLE IF EXISTS do_coaching_runs;
DROP TABLE IF EXISTS do_sample_libraries;
DROP TABLE IF EXISTS do_citation_records;
DROP TABLE IF EXISTS do_knowledge_cards;
