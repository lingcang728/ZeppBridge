import { defineMessages } from '../../i18n';

/** 数据健康页最上面「交给 Agent 检查」的文案和提示词。 */
export const agentCheckMessages = defineMessages(
  {
    title: '交给 Agent 检查',
    lead: '复制给电脑上的 Claude Code、Codex 等 Agent，让它替你找哪里不对。',
    copy: '复制提示词',
    copied: '已复制，粘到 Agent 里发送',
    copyFailed: '没复制上。展开下面这段，选中后手动复制',
    preview: '查看将复制的内容',
    prompt: (cli: string, when: string, snapshot: string) => `帮我检查 ZeppBridge 的本机数据是否正常。ZeppBridge 是一个桌面应用，把 Amazfit / Zepp 手表的数据同步到本机 SQLite 数据库。

怎么查，按顺序选第一个能用的：
1. 已经连着 zeppbridge 这个 MCP：先读资源 zeppbridge://guide，再调用 get_data_health。
2. 没连 MCP：运行 zeppbridge-cli status --json（只读，不联网）。${cli ? `程序在 ${cli}` : '它和 ZeppBridge 主程序在同一个文件夹；找不到就跳过。'}
3. 都用不了：看最下面的快照。

告诉我：
- 哪条数据有问题，卡在取回、解析还是写入；缺的日子像是没戴表，还是没同步下来。
- 每个问题我该怎么做。能在 ZeppBridge 里点的，写明在哪里点。
- 没有问题就直接说没有问题。

注意：运动、体重和最大摄氧量不是天天都有，空着的日子不算缺。先只检查，不要改数据库文件；要同步或重新解析，先问我。

快照（${when}）：
${snapshot}`,
  },
  {
    title: 'Let an agent check',
    lead: 'Copy this to Claude Code, Codex or another agent on this computer and let it find what is wrong.',
    copy: 'Copy prompt',
    copied: 'Copied. Paste it into your agent and send',
    copyFailed: 'Could not copy. Open the text below and copy it by hand',
    preview: 'See what will be copied',
    prompt: (cli: string, when: string, snapshot: string) => `Check whether my local ZeppBridge data is healthy. ZeppBridge is a desktop app that syncs Amazfit / Zepp watch data into a local SQLite database.

How to check — use the first one that works:
1. The zeppbridge MCP is connected: read the resource zeppbridge://guide, then call get_data_health.
2. No MCP: run zeppbridge-cli status --json (read-only, no network). ${cli ? `The program is at ${cli}` : 'It sits in the same folder as the ZeppBridge program; skip this if you cannot find it.'}
3. Neither works: read the snapshot at the bottom.

Tell me:
- Which data has a problem, and whether it stopped at fetch, parse or write; whether missing days look like an unworn watch or a failed sync.
- What I should do about each problem. If I can do it in ZeppBridge, say where to click.
- If nothing is wrong, just say so.

Note: workouts, weight and VO₂max do not arrive every day, so blank days there are not gaps. Only check for now and do not modify the database file; ask me before you sync or reprocess.

Snapshot (${when}):
${snapshot}`,
  },
  {
    title: 'Que lo revise un agente',
    lead: 'Cópialo a Claude Code, Codex u otro agente de este equipo para que busque qué falla.',
    copy: 'Copiar instrucciones',
    copied: 'Copiado. Pégalo en tu agente y envíalo',
    copyFailed: 'No se pudo copiar. Abre el texto de abajo y cópialo a mano',
    preview: 'Ver lo que se copiará',
    prompt: (cli: string, when: string, snapshot: string) => `Revisa si mis datos locales de ZeppBridge están bien. ZeppBridge es una aplicación de escritorio que sincroniza los datos de relojes Amazfit / Zepp en una base de datos SQLite local.

Cómo revisarlo; usa la primera opción que funcione:
1. El MCP zeppbridge está conectado: lee el recurso zeppbridge://guide y luego llama a get_data_health.
2. Sin MCP: ejecuta zeppbridge-cli status --json (solo lectura, sin red). ${cli ? `El programa está en ${cli}` : 'Está en la misma carpeta que ZeppBridge; si no lo encuentras, sáltate este paso.'}
3. Si nada funciona: usa la instantánea del final.

Dime:
- Qué datos tienen un problema y si se quedó en la descarga, el análisis o la escritura; si los días que faltan parecen de reloj sin poner o de sincronización fallida.
- Qué debo hacer con cada problema. Si se hace en ZeppBridge, indica dónde hacer clic.
- Si todo está bien, dilo sin más.

Nota: los entrenamientos, el peso y el VO₂max no llegan todos los días; los días en blanco ahí no son huecos. De momento solo revisa y no modifiques el archivo de la base de datos; pregúntame antes de sincronizar o reprocesar.

Instantánea (${when}):
${snapshot}`,
  },
  'components/health/agentCheck',
);
