import { defineMessages } from '../i18n';

/*
 * 「为什么有些数据没有？」——设置页账号卡常驻入口和 3.0.2 更新说明第一页共用这一份。
 * 措辞对照 docs/reference/official-api-facts.zh-CN.md 的接口事实与 official/fetch.rs 实际在拉的流：
 * 官方能给心率、睡眠、步数、运动、PAI、体重；没有 HRV、血氧、全天压力、准备度、
 * Charge、训练负荷、饮食；补拉历史只走高级数据。不夸大、不承诺。
 * `*Has` 是用 `|` 分隔的清单，界面拆成一枚枚小标签；翻译时保留 `|`。
 * `advancedBind` 里的菜单路径只核对过简体中文版 Zepp App：其他语言照英文那句译，不写菜单名。
 * 凭据那句对照 docs/reference/security-and-privacy.zh-CN.md「凭据」：密码填在 Zepp 的登录窗口里，应用只存登录凭据，不存密码。
 * 另外 9 种语言在 src/i18n/locales/*.ts 的 'components/WhyHalfData' 下（还没翻的键记在 locales/<语言>.pending.txt）。
 */
export const whyHalfDataMessages = defineMessages(
  {
    title: '为什么有些数据没有？',
    lead: 'ZeppBridge 有两条连接，能拿到的数据不一样。',
    officialName: '官方授权',
    officialHas: '心率|睡眠|步数|跑步和步行|PAI|体重',
    officialLogin: '浏览器里授权，Google、Apple、小米等都能用',
    officialLacks: '不能补拉更早的历史',
    advancedName: '高级数据',
    advancedHas: 'HRV|血氧|全天压力|准备度|Charge|训练负荷|骑行等其余运动|饮食记录|设备识别|更早的历史',
    advancedLogin: '只能用 Zepp 邮箱 / 手机号 + 密码登录',
    advancedNoThirdParty: '不支持 Google、Apple、微信、小米等第三方登录',
    advancedBind: '用这些方式注册的，先在 Zepp App 绑定邮箱：首页右上角头像 → 最下面「设置」→「账号与安全」→「更换邮箱」',
    advancedKeep: '密码填在 Zepp 登录页；登录凭据只存本机，不经过 ZeppBridge 的服务器',
    footer: '只连官方授权时，高级数据那一栏都拿不到——这是官方开放的权限不够，不是 ZeppBridge 出了问题。我们已向华米反馈，至今没有回复。',
    close: '知道了',
  },
  {
    title: 'Why is some data missing?',
    lead: 'ZeppBridge has two connections, and they don’t return the same data.',
    officialName: 'Official authorization',
    officialHas: 'Heart rate|Sleep|Steps|Runs and walks|PAI|Weight',
    officialLogin: 'Approve in your browser; Google, Apple, Xiaomi and others work',
    officialLacks: 'Can’t backfill older history',
    advancedName: 'Advanced data',
    advancedHas: 'HRV|Blood oxygen|All-day stress|Readiness|Charge|Training load|Cycling and other workouts|Food logs|Device identification|Older history',
    advancedLogin: 'Zepp email or phone number + password only',
    advancedNoThirdParty: 'Google, Apple, WeChat, Xiaomi and other third-party sign-in don’t work',
    advancedBind: 'Signed up that way? Link an email to that account in the Zepp app first',
    advancedKeep: 'You type the password on Zepp’s sign-in page; credentials stay on this computer and never pass through ZeppBridge’s server',
    footer: 'With official authorization alone, nothing in the Advanced data column comes through. That’s a limit of what the official channel offers, not a ZeppBridge bug. We’ve raised it with Zepp (Huami) and haven’t had a reply.',
    close: 'Got it',
  },
  {
    title: '¿Por qué faltan algunos datos?',
    lead: 'ZeppBridge tiene dos conexiones y no devuelven los mismos datos.',
    officialName: 'Autorización oficial',
    officialHas: 'Frecuencia cardíaca|Sueño|Pasos|Carreras y caminatas|PAI|Peso',
    officialLogin: 'Autoriza la conexión en el navegador; también puedes usar Google, Apple, Xiaomi y otros servicios',
    officialLacks: 'No recupera historial anterior',
    advancedName: 'Datos avanzados',
    advancedHas: 'VFC|Oxígeno en sangre|Estrés de todo el día|Recuperación|Charge|Carga de entrenamiento|Ciclismo y otros entrenamientos|Registros de comida|Identificación de dispositivos|Historial anterior',
    advancedLogin: 'Solo correo o teléfono de Zepp + contraseña',
    advancedNoThirdParty: 'No funciona con Google, Apple, WeChat, Xiaomi ni otros inicios de sesión externos',
    advancedBind: '¿Te registraste con una de esas opciones? Primero vincula una dirección de correo electrónico a esa cuenta desde la app Zepp',
    advancedKeep: 'Introduce la contraseña en la página de inicio de sesión de Zepp; las credenciales se guardan solo en este ordenador y nunca pasan por los servidores de ZeppBridge',
    footer: 'Con solo la autorización oficial no llega nada de la columna Datos avanzados. Es un límite del canal oficial, no un fallo de ZeppBridge. Se lo hemos comunicado a Zepp (Huami) y no hay respuesta.',
    close: 'Entendido',
  },
  'components/WhyHalfData',
);
