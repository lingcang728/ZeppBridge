use chrono::Local;

use std::collections::{BTreeMap, BTreeSet};

use std::path::Path;

use std::process::ExitCode;

use std::sync::atomic::AtomicBool;

use std::sync::Arc;

use std::time::{Duration, Instant};

use zeppbridge_core::auth::AuthManager;

use zeppbridge_core::connectors::ZeppConnector;

use zeppbridge_core::contract;

use zeppbridge_core::export_fit;

use zeppbridge_core::export_formats;

use zeppbridge_core::fetcher::DataFetcher;

use zeppbridge_core::models::error::{sanitize_user_text, HeadlessProblem};

use zeppbridge_core::models::{error::ZeppBridgeError, ExportDetail, ExportScope, ExportSelection};

use zeppbridge_core::paths;

use zeppbridge_core::records;

use zeppbridge_core::storage::write_lock::{self, WriteLockError, WritePurpose};

use zeppbridge_core::storage::{Database, ReplayPlan, EXPORT_DATA_TYPES, NORMALIZER_REVISION};

use zeppbridge_core::sync::{SyncManager, SyncReport};

mod args;
mod cmd_analyze;
mod cmd_details;
mod cmd_export;
mod cmd_fit;
mod cmd_food;
mod cmd_logbook;
mod cmd_probe;
mod cmd_reprocess;
mod cmd_serve;
mod cmd_status;
mod cmd_sync;
mod cmd_web;
mod cmd_workout_edit;
mod cmd_xunji;
mod cmd_zones;
mod exit;
mod headless_official;
#[cfg(test)]
mod tests;

use args::*;
use cmd_export::*;
use cmd_fit::*;
use cmd_probe::*;
use cmd_reprocess::*;
use cmd_status::*;
use cmd_sync::*;
use exit::*;

const VERSION: &str = env!("CARGO_PKG_VERSION");

/* --------------------------- 退出码契约 ---------------------------
 * 这几个数字是对调度脚本的承诺，只能新增，不能改含义。 */

/// 一切正常。
const EXIT_OK: u8 = 0;

/// 命令本身写错了（未知子命令、缺参数、参数非法）。
const EXIT_USAGE: u8 = 2;

/// 还没有连接 Zepp 账号，或者凭据已失效。
///
/// 最常见的两种：从没登录过；以及把另一台机器的 `data` 文件夹整个拷了过来
/// ——库和 `auth.json` 都在，令牌却从来不在文件里（issue #40）。两种都要人
/// 出面：在桌面应用里登录，或者用 `ZEPPBRIDGE_CREDENTIAL_STORE` 把令牌交进
/// 来。见 docs/guides/linux.md。
const EXIT_NOT_CONFIGURED: u8 = 3;

/// 另一个 ZeppBridge 进程正在写库。稍后重试即可，不是错误。
const EXIT_BUSY: u8 = 4;

/// 云端请求失败（网络、鉴权、限流）。
const EXIT_CLOUD: u8 = 5;

/// 本机数据库出问题。
const EXIT_DATABASE: u8 = 6;

/// 本机数据库的 schema 版本和这个程序对不上。需要先升级其中一边。
const EXIT_SCHEMA: u8 = 7;

/// Sync returned a report with one or more failed streams.
const EXIT_INCOMPLETE_SYNC: u8 = 8;

/// 其他失败。
const EXIT_FAILED: u8 = 1;

/// The CLI ships inside the installer, so its human-readable output is English.
///
/// 注释保持中文，这里只是发出去给用户看的那一层。理由见仓库约定：随安装包
/// 发出去的说明用英文，而 issue #40 那位 Linux 用户撞上的正是一句他读不懂的
/// 中文提示。`--json` 的字段名和退出码是契约，一个字都没动。
///
/// **边界在哪：** 这个文件里的每一句人读文案都是英文了。从 `zeppbridge-core`
/// 冒上来的错误由 `exit.rs` 的 `user_text()` 按变体出英文；带自由文本的变体，
/// 原话是中文时换成错误码，不把中英文混在同一句里（core 那七百多处中文原话是
/// 桌面端的兜底，桌面端按码查本地文案、根本不显示它们）。
const HELP: &str = "\
zeppbridge-cli — the non-interactive command line for ZeppBridge

Usage:
  zeppbridge-cli <command> [options]

Commands:
  status              Print local database and account status (no network)
  sync                Sync from the Zepp cloud into the local SQLite database
  sleep-history       Fetch official sleep and naps for a date range
  workout-details     Show coverage or fetch a bounded batch of historical workout details
  probe               Check candidate health endpoints without importing data
  reprocess           Replay stored payloads with the current parser (no network)
  analyze             Strength, same-route, zone-week and period comparisons, Body Age (no network)
  zones               Heart-rate zone models and their measured bases; choose one (no network)
  export              Export local data as JSON / CSV / GPX / FIT
  fit-override        Replace a workout with a corrected .fit on this machine, undo, or list
  import-xunji        Import recent strength sessions from 训记 (Xunji) into this machine only
  set-type            Correct local workout types: --workout ID (repeatable) --type TYPE | --clear
  hide                Hide local workouts: --workout ID (repeatable); --list lists hidden workouts
  restore             Restore hidden workouts: --workout ID (repeatable)
                       Each edit returns an ID; --undo EDIT_ID reverses the whole edit
  shoes               Running shoes: list | save --file <path|-> | delete --id N
  races               Races: list | save --file <path|-> | delete --id N
  food                Logged meals: list [--days N] | photo --id N (prints the image path)
  serve               Run the read-only REST API until stopped (for self-hosted pull)
  web                 Show your data in a browser, read-only, until stopped
  pull-token          Pull token for serve: status | show | rotate | revoke
  contract            Print the read contract (units, time zone, source, missing values)
  version             Print the version
  help                Print this help

sync options:
  --mode <incremental|initial|history>   Default: incremental
  --channel <advanced|official>          Select one channel (default: use configured channels)
  --days <N>                             history mode only; 1-3650
  --max-chunks <N>                       >365 days: monthly chunks per run; 1-720 (default 24)
  --retry-failed                         >365 days: retry exhausted failed chunks
                                         Rerun to resume; Ctrl+C stops safely. Archive/retention must cover the range.
  --no-reprocess                         Skip the parser replay before syncing
  --json                                 Emit a machine-readable sync report

sleep-history options:
  --from <YYYY-MM-DD>                    First sleep date, inclusive
  --to <YYYY-MM-DD>                      Last sleep date, inclusive
  --json                                 Emit a machine-readable report

reprocess options:
  --all                     Replay every payload, not only what a parser upgrade owes
  --json                    Emit a machine-readable replay report

workout-details options:
  --status                  Read coverage only (no network); optional --channel filter
  --channel <advanced|official>  Required for fetching; uses that channel's credentials
  --max-items <N>            Fetch at most 1-40 workouts (default 20)
  --retry-failed            Reset failed requests for the selected channel before fetching
  --json                    Emit coverage, completion and cancellation state
  Rerun to resume. Ctrl+C pauses safely; persisted and cloud-empty details are skipped.

probe options:
  --streams <a,b,c>          Default: blood_pressure; also heart_rate,daily_summary,
                            candidates (event types not synced yet, e.g. skin temperature)
  --days <N>                Heart rate / daily summary window; 1-365 (default 7)
  --json                    Emit counts, field names and errors only; no readings

export options:
  --format <json|csv|gpx|fit>  Default: json; fit needs --out to point at a directory
                               (csv, gpx and fit always export full detail)
  --from <YYYY-MM-DD>       Use together with --to
  --to <YYYY-MM-DD>
  --workout <id>            Export one workout; mutually exclusive with --from/--to
  --types <a,b,c>           Default: workouts,daily_activity,sleep
                            Allowed: heart_rate, hrv, hrv_rmssd, respiratory_rate,
                            pai, lactate_threshold, daily_activity, sleep, workouts,
                            recovery, steps, spo2, stress, training_load, vo2max,
                            weight, food, blood_pressure
  --detail <summary|full>   Default: summary
  --include-hidden          Also export naps hidden as misdetected (JSON marks
                            each one hidden_by_user)
  --out <path>              Default: write to stdout

import-xunji options:
  --days <N>                Today and the N-1 days before; 1-366 (default 30)
  --fill-watch              When a session overlaps a watch strength workout, add its sets
                            to it instead of skipping it (watch heart rate and totals stay)
  --json                    Emit added / duplicate / unreadable counts and days not fetched
                            Uses the API key saved in the desktop app. Not written to Zepp.
                            Re-importing the same days updates sessions imported earlier.

analyze options (read-only; the same analysis as the MCP tools):
  analyze strength          --action <code> | --muscle <group>, --days <N> (default 84),
                            --limit <N> (exercises, 1-50, default 8)
                            Muscle groups: chest, back, shoulders, biceps, triceps,
                            forearms, core, glutes, legs
  analyze route             --workout <id> (default: the latest route done three times),
                            --days <N> (default 730), --limit <N> (1-39, default 20)
  analyze zones             --days <N> (default 84); uses the zone model chosen in the app
                            or with zones --set
  analyze compare           --days <N> (default 28: that many days up to yesterday against
                            the days before them), or --from/--to with optional
                            --with-from/--with-to
  analyze age               Body Age: the six factors, their years and what is missing; uses
                            the birth month and sex entered in the app
  --days goes up to 3650. Every metric in --json has source, unit, window and coverage.

zones options (the choice the desktop app's training page makes):
  zones                     The models (available or not), the measured bases (id, kind,
                            value, source) and the choice; --days <N> (default 84) for its zones
  zones --set <model>       Choose max_hr, hr_reserve or lactate_threshold, with the bases
                            it needs: --max-basis <id>, --resting-basis <id>,
                            --threshold-basis <id> (ids from zones)
  zones --clear             Back to no model chosen

fit-override options (exactly one form):
  --workout <id> --fit <file.fit>   Replace that workout with the corrected file
  --workout <id> --remove           Undo the replacement; Zepp's values come back
  --list                            List the replacements on this machine
  A replacement lives only in this machine's library (Zepp has no way to import a
  workout). It survives later syncs, reprocess and parser replays. Workout IDs
  come from Zepp and are the same on every machine, so the same command can be
  scripted on each one.

shoes / races options:
  list                      Shoes with distance and wear, plus Zepp gear IDs not added yet;
                            or every race with its matched workout
  save --file <path|->      Add or update one entry from a JSON object (\"-\" reads stdin).
                            Shoe: name, sport (running|trail|walking|hiking), retire_km,
                            started_on (YYYY-MM-DD); optional id, is_default, zepp_gear_id,
                            start_km, retired_on, notes.
                            Race: name, race_date, sport (running|trail|cycling|swimming|
                            triathlon|other), priority (a|b|c); optional id, distance_m,
                            goal_seconds, result_seconds, workout_id, notes.
                            Include \"id\" to update an existing entry; prints the id.
  delete --id <N>           Delete one entry; exits 1 (not_found) if there is no such id
  These are the same records as the desktop Journal page. AI tools read them through
  MCP get_athlete_profile and can add or update them with save_shoe / save_race;
  those writes show up under Recent AI changes and can be undone.

food options (read-only, no network):
  list                      Meals synced from Zepp and logged on this machine, newest first;
                            --days <N> (default 7, up to 1825). Meals logged here have an id,
                            and a path in \"photo\" when a screenshot or photo was kept
  photo --id <N>            Print the path of that meal's image; exits 1 (not_found) without one
  Missing nutrients are left out, never 0. AI tools correct meals through MCP save_food_entry.

serve (environment, no options):
  ZEPPBRIDGE_LISTEN         Listen address; default 127.0.0.1:43921 (this machine only)
  ZEPPBRIDGE_PULL_TOKEN     Pull token (32+ characters); otherwise the stored one
                            (`pull-token rotate`). Required beyond loopback, or serve
                            refuses to start. Plaintext HTTP: keep it on a private
                            container network or behind an HTTPS reverse proxy.
  Routes: GET /v1/records, /v1, /health. Read-only; GPS only with include_gps=true.
  The pull token cannot read the desktop app's other routes. Stop with Ctrl+C / SIGTERM.

Common options:
  --json                    Machine-readable output on stdout, human notes on stderr

Exit codes:
  0 success        1 failure          2 usage error   3 no account connected
  4 another process is writing        5 cloud request failed
  6 local database error             7 database version does not match this binary
  8 sync incomplete (one or more streams failed)

Parser upgrades:
  When the parser rules change (new workout codes, sleep-stage corrections, the
  all-day stress curve), records already stored locally were produced by the old
  rules and only catch up after a replay. The desktop app does this on launch; a
  headless install never has that launch, so: `sync` runs it automatically before
  syncing (turn it off with --no-reprocess), `status` only reports it, and
  `reprocess` is the one you can run at any time. A replay uses no network and
  does not touch the \"last cloud sync\" timestamp.

Privacy:
  Reads and writes the local data directory only. Listens on no port, except
  `serve`, which you start yourself. Never prints tokens (except `pull-token
  show` / `rotate`, which you ask for), cookies or a full account name.
";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let code = run(&args);
    ExitCode::from(code)
}

fn run(args: &[String]) -> u8 {
    let Some(command) = args.first().map(String::as_str) else {
        eprint!("{HELP}");
        return EXIT_USAGE;
    };
    let rest = &args[1..];
    match command {
        "help" | "--help" | "-h" => {
            print!("{HELP}");
            EXIT_OK
        }
        "version" | "--version" | "-V" => {
            println!("zeppbridge-cli {VERSION}");
            EXIT_OK
        }
        "contract" => {
            print_contract();
            EXIT_OK
        }
        "status" => cmd_status(rest),
        "sync" => cmd_sync(rest),
        "sleep-history" => headless_official::cmd_sleep_history(rest),
        "workout-details" => cmd_details::cmd_details(rest),
        "probe" => cmd_probe(rest),
        "reprocess" => cmd_reprocess(rest),
        "analyze" => cmd_analyze::cmd_analyze(rest),
        "zones" => cmd_zones::cmd_zones(rest),
        "export" => cmd_export(rest),
        "fit-override" => cmd_fit_override(rest),
        "import-xunji" => cmd_xunji::cmd_import_xunji(rest),
        "set-type" | "hide" | "restore" => cmd_workout_edit::cmd_workout_edit(command, rest),
        "food" => cmd_food::cmd_food(rest),
        "shoes" | "races" => cmd_logbook::cmd_logbook(command, rest),
        "serve" => cmd_serve::cmd_serve(rest),
        "web" => cmd_web::cmd_web(rest),
        "pull-token" => cmd_serve::cmd_pull_token(rest),
        other => {
            eprintln!("Unknown command: {other}\n");
            eprint!("{HELP}");
            EXIT_USAGE
        }
    }
}

/* ------------------------------ 参数解析 ------------------------------
 * 手写而不是引入 clap：三个子命令十来个开关，换来的是零新增依赖和
 * 完全可控的退出码与帮助文案。 */
