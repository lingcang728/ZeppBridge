import { defineMessages } from '../i18n';

/* 只连官方授权时的说明。另外 7 种语言在 src/i18n/locales/*.ts 的 'components/OfficialOnlyNote' 下。 */
export const officialOnlyNoteMessages = defineMessages(
  {
    text: '只连了 Zepp 官方授权：心率、睡眠、步数、跑步和步行、PAI、体重会同步。HRV、血氧、压力、准备度、训练负荷、骑行等其余运动和设备识别，官方没有开放，需再连「高级数据」。',
    short: '只连了官方授权：骑行等其余运动和设备识别，也要连「高级数据」。',
    workouts: '只连了官方授权：官方接口只给跑步、步行等部分运动，骑行、力量训练、球类等要再连「高级数据」才有。',
    action: '去连接',
    empty: '只连了 Zepp 官方授权，而官方接口这次只给了 PAI：睡眠、心率、步数和运动都是空的。Zepp App 里有这些数据的话，是官方接口没有对这个账号开放；连上「高级数据」通常就能拿到。仍然不行，请在「写信给作者」里附上诊断。',
    emptyAdvanced: '连了「高级数据」，同步后仍然没有睡眠、心率和步数：云端这个账号下没有这些数据。最常见的是这里登录的不是 Zepp App 里正在用的那个账号，请在 Zepp App「我的」里核对登录的手机号或邮箱。一致仍然这样，请在「写信给作者」里附上诊断。',
    checkAccount: '核对账号',
  },
  {
    text: 'Only official Zepp authorization is connected: heart rate, sleep, steps, runs and walks, PAI and weight sync. The official API does not offer HRV, blood oxygen, stress, readiness, training load, cycling and other workouts, or device identification — connect Advanced data for those.',
    short: 'Only official authorization is connected. Cycling and other workouts, and device identification, need Advanced data too.',
    workouts: 'Only official authorization is connected. The official API returns runs, walks and a few other workouts; cycling, strength training, racket sports and the rest need Advanced data.',
    action: 'Connect',
    empty: 'Only official Zepp authorization is connected, and the official API returned nothing but PAI: sleep, heart rate, steps and workouts came back empty. If the Zepp app shows them, the official API is not serving them for this account; connecting Advanced data usually brings them in. If it still does not, send a diagnostic with Write to the author.',
    emptyAdvanced: 'Advanced data is connected, but after syncing there is still no sleep, heart rate or steps: the cloud has none of this for this account. Most often this is not the account the Zepp app is signed in to; check the phone number or email under Profile in the Zepp app. If they match and it still happens, send a diagnostic with Write to the author.',
    checkAccount: 'Check account',
  },
  {
    text: 'Solo está conectada la autorización oficial de Zepp: se sincronizan frecuencia cardíaca, sueño, pasos, carreras y caminatas, PAI y peso. La API oficial no ofrece VFC, oxígeno en sangre, estrés, recuperación, carga de entrenamiento, ciclismo y otros entrenamientos ni la identificación de dispositivos; conecta «Datos avanzados» para verlos.',
    short: 'Solo está conectada la autorización oficial. El ciclismo y otros entrenamientos, además de la identificación de dispositivos, también requieren Datos avanzados.',
    workouts: 'Solo está conectada la autorización oficial. La API oficial devuelve carreras, caminatas y pocos entrenamientos más; ciclismo, fuerza, deportes de raqueta y el resto necesitan «Datos avanzados».',
    action: 'Conectar',
    empty: 'Solo está conectada la autorización oficial de Zepp, y la API oficial no ha devuelto más que PAI: sueño, frecuencia cardíaca, pasos y entrenamientos han llegado vacíos. Si la aplicación Zepp los muestra, es que la API oficial no los entrega para esta cuenta; al conectar «Datos avanzados» suelen aparecer. Si no, envía un diagnóstico desde «Escribir al autor».',
    emptyAdvanced: 'La conexión de «Datos avanzados» está activa, pero después de sincronizar siguen sin aparecer los datos de sueño, frecuencia cardíaca ni pasos: la nube no contiene esos datos para esta cuenta. Lo más común es que la cuenta conectada aquí no sea la misma que usas en la app Zepp. En «Perfil» de la app Zepp, comprueba el número de teléfono o el correo electrónico que usaste para iniciar sesión y compáralo con el de la cuenta conectada a ZeppBridge. Si coinciden y los datos siguen sin aparecer, adjunta un diagnóstico desde «Escribir al autor».',
    checkAccount: 'Comprobar cuenta',
  },
  'components/OfficialOnlyNote',
);
