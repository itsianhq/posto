// Seeds the local D1 database with a ready-to-use admin, mailboxes and one message,
// so the app can be exercised at http://localhost:3000 without running /setup.
// Usage: pnpm db:migrate:local && pnpm seed:local
import { execFileSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { hashPassword } from "better-auth/crypto"

const email = "admin@local.test"
const teammate = "bob@local.test"
const password = "localtest123"
const now = Date.now()
const hash = await hashPassword(password)
const q = (s) => `'${String(s).replace(/'/g, "''")}'`

const msg = (id, thread, mailbox, from, to, subject, body, at) => `
INSERT OR REPLACE INTO messages(id,thread_id,mailbox_id,direction,rfc_message_id,from_json,to_json,subject,snippet,html_body,text_body,received_at,auth_dmarc,created_at,updated_at) VALUES (${q(id)},${q(thread)},${q(mailbox)},'in',${q(`<${id}@example.com>`)},${q(JSON.stringify(from))},${q(JSON.stringify([{ name: "", address: to }]))},${q(subject)},${q(body)},${q(`<div dir="ltr">${body}</div>`)},${q(body)},${at},'pass',${at},${at});
DELETE FROM messages_fts WHERE message_id = ${q(id)};
INSERT INTO messages_fts(message_id,mailbox_id,subject,sender,recipients,body) VALUES (${q(id)},${q(mailbox)},${q(subject)},${q(`${from.name} ${from.address}`)},${q(to)},${q(body)});`
const thread = (id, mailbox, subject, snippet, from, to, at, extra = {}) => `
INSERT OR REPLACE INTO threads(id,mailbox_id,subject,subject_norm,snippet,participants_json,folder,message_count,last_message_at,status,assignee_user_id) VALUES (${q(id)},${q(mailbox)},${q(subject)},${q(subject.toLowerCase())},${q(snippet)},${q(JSON.stringify([from, to]))},'inbox',1,${at},${extra.status ? q(extra.status) : "NULL"},${extra.assignee ? q(extra.assignee) : "NULL"});`
const support = "support@bazzar.test"
const ago = (min) => now - min * 60_000

const sql = `
DELETE FROM settings; DELETE FROM notes; DELETE FROM thread_labels; DELETE FROM labels;
DELETE FROM mailbox_members; DELETE FROM mailboxes; DELETE FROM domains;
DELETE FROM account; DELETE FROM session; DELETE FROM user;
INSERT INTO settings(key,value) VALUES ('auth_secret','local-dev-secret-0123456789abcdef0123456789'),('team_name','Local Team'),('setup_completed_at','${new Date(now).toISOString()}'),('account_id','local'),('worker_name','posto');
INSERT INTO user(id,name,email,email_verified,role,created_at,updated_at) VALUES ('u1','Local Admin',${q(email)},1,'admin',${now},${now}),('u2','Bob Teammate',${q(teammate)},1,'member',${now},${now});
INSERT INTO account(id,account_id,provider_id,user_id,password,created_at,updated_at) VALUES ('a1','u1','credential','u1',${q(hash)},${now},${now}),('a2','u2','credential','u2',${q(hash)},${now},${now});
INSERT INTO domains(id,name,zone_id,routing_status,sending_status) VALUES ('d1','bazzar.test','z1','ready','ready');
INSERT INTO mailboxes(id,domain_id,local_part,display_name,type) VALUES ('m1','d1','admin','Local Admin','personal'),('m2','d1','support','Support','shared'),('m3','d1','bob','Bob Teammate','personal');
INSERT INTO mailbox_members(mailbox_id,user_id,role,can_send) VALUES ('m1','u1','owner',1),('m2','u1','owner',1),('m2','u2','member',1),('m3','u2','owner',1);
INSERT OR REPLACE INTO contacts(mailbox_id,email,name,use_count,last_used_at) VALUES ('m1','bob@example.com','Bob Example',3,${now});
${thread("t1", "m1", "Hello", "Check", "ian@example.com", "admin@bazzar.test", now)}
${msg("msg1", "t1", "m1", { name: "Ian", address: "ian@example.com" }, "admin@bazzar.test", "Hello", "Check", now)}
${thread("t2", "m2", "Refund for order 1042", "I was charged twice for my order.", "maria@example.com", support, ago(5), { status: "open" })}
${msg("msg2", "t2", "m2", { name: "Maria Lopez", address: "maria@example.com" }, support, "Refund for order 1042", "Hi, I was charged twice for my order 1042. Could you refund the duplicate charge?", ago(5))}
${thread("t3", "m2", "App crashes on login", "Since the last update the app crashes.", "dev@client.example", support, ago(30), { status: "open", assignee: "u2" })}
${msg("msg3", "t3", "m2", { name: "Chen Wei", address: "dev@client.example" }, support, "App crashes on login", "Since the last update the app crashes when I tap Sign in. Attaching nothing yet.", ago(30))}
${thread("t4", "m2", "Invoice for March", "Please send the March invoice.", "accounts@acme.example", support, ago(120), { status: "open" })}
${msg("msg4", "t4", "m2", { name: "Acme Accounts", address: "accounts@acme.example" }, support, "Invoice for March", "Please send the March invoice to this address. Thanks!", ago(120))}
${thread("t5", "m2", "Thanks for the quick fix", "All working now, thank you.", "maria@example.com", support, ago(60 * 26), { status: "closed" })}
${msg("msg5", "t5", "m2", { name: "Maria Lopez", address: "maria@example.com" }, support, "Thanks for the quick fix", "All working now, thank you.", ago(60 * 26))}
INSERT INTO labels(id,mailbox_id,name,color) VALUES ('l1','m2','Billing','amber'),('l2','m2','Bug','red'),('l3','m2','Follow up','blue');
INSERT INTO thread_labels(thread_id,label_id) VALUES ('t2','l1'),('t4','l1'),('t3','l2');
INSERT INTO notes(id,thread_id,user_id,body,created_at) VALUES ('n1','t3','u2','I can reproduce this on Android 15. Looking into it.',${ago(20)});
`
const file = join(mkdtempSync(join(tmpdir(), "posto-seed-")), "seed.sql")
writeFileSync(file, sql)
execFileSync("pnpm", ["exec", "wrangler", "d1", "execute", "DB", "--local", "--file", file], { stdio: "ignore" })
console.log(`Seeded local DB. Sign in as ${email} or ${teammate}, password ${password}`)
