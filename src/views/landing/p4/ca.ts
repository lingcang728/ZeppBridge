/** Catalan P4 copy. Same shape as zh in ../p4Copy.ts; only the strings differ. */
import type { P4Copy } from '../p4Copy';

const pack: P4Copy = {
  chapters: [
    { id: 'motion', name: 'Disseny', title: 'Amor a primera vista.', lead: 'Navegació de vidre, targetes que es transformen en pàgines i dies que fulleges com una baralla.', points: [
      { id: 'glass', title: 'Vidre', text: 'Mantén premut i llisca a poc a poc per la barra de navegació; toca per canviar. Les vores refracten la llum sota el dit.', scene: 'glass' },
      { id: 'morph', title: 'Transformació', text: 'Una targeta s’obre com una pàgina sencera i, en sortir-ne, torna al seu lloc. El més important al davant; la resta, enrere.', scene: 'morph' },
      { id: 'poker', title: 'Baralla', text: 'Passa d’un dia a l’altre i desplega setmanes o mesos sencers. Desa els millors moments a la capsa de records.', scene: 'poker' },
      { id: 'theme', title: 'Dia i nit', text: 'Temes clar i fosc. Amb un toc, cau la nit a la pantalla.', scene: 'theme' },
    ] },
    { id: 'connection', name: 'Connexió', title: 'Els teus registres del núvol, de nou a l’escriptori.', lead: 'Connecta el teu compte de Zepp i sincronitza les dades amb aquest ordinador. Tria la freqüència i deixa que la sincronització automàtica se n’ocupi.', points: [
      { id: 'account', title: 'Inici de sessió oficial', text: 'Inicia la sessió a Zepp des del navegador del sistema; també funcionen els comptes que hi accedeixen amb Google, Apple, Xiaomi o Facebook. Consulta l’estat de l’autorització quan vulguis.', scene: 'account' },
      { id: 'sync', title: 'Sincronització automàtica', text: 'Desactivada, 15, 30 o 60 minuts. Tu descanses; el sistema sincronitza.', scene: 'sync' },
      { id: 'devices', title: 'Reconeix el teu rellotge', text: 'Identifica el model automàticament. Si s’equivoca, el pots indicar tu.', scene: 'devices' },
      { id: 'local', title: 'Només al teu ordinador', text: 'Els registres de salut sincronitzats des de Zepp es desen al teu ordinador i no passen pels nostres servidors. Tu tries quines dades comparteixes amb la IA.', scene: 'local' },
    ] },
    { id: 'records', name: 'Claredat', title: 'Desenes de mètriques, d’un sol cop d’ull.', lead: 'Consulta totes les tendències en una sola pantalla i coneix de seguida el teu estat físic. Obre qualsevol mètrica per veure’n l’historial complet.', points: [
      { id: 'overview', title: 'Al teu gust', text: 'Primer el son o els entrenaments: ordena la pantalla principal segons les teves prioritats. Explora-la i obre’n els detalls.', scene: 'overview' },
      { id: 'normal', title: 'El teu rang habitual', text: 'La línia sota cada mètrica és el teu rang habitual, no el d’altres persones. Toca «?» per veure d’on surt.', scene: 'normal' },
      { id: 'workouts', title: 'Cada cursa deixa empremta', text: 'Compara cada sessió amb entrenaments anteriors de distància semblant i revisa la freqüència cardíaca, el ritme i el recorregut.', scene: 'workouts' },
      { id: 'gaps', title: 'Sense dades inventades', text: 'Si no s’ha registrat, es deixa en blanc. Sense zeros falsos, valors repetits ni estimacions inventades.', scene: 'gaps' },
    ] },
    { id: 'journal', name: 'Arxiu', title: 'Cada entrenament compta.', lead: 'Anells de creixement, el teu historial, com t’has sentit després de cada sessió i les cartes de l’autor: tot desat en aquest ordinador.', points: [
      { id: 'rings', title: 'Anells', text: 'Un anell per any. Les setmanes que has entrenat més són més amples.', scene: 'rings' },
      { id: 'journal', title: 'Historial', text: 'Millors marques, compte enrere per a les curses i un mur de medalles. Les sabatilles t’avisen quan arriben al quilometratge previst.', scene: 'journal' },
      { id: 'feel', title: 'Després d’entrenar', text: 'Puntua la sessió, indica on et fa mal i apunta quines sabatilles duies.', scene: 'feel' },
      { id: 'import', title: 'Importar i ordenar', text: 'Importa fitxers GPX, FIT i exportacions de Strava. Selecciona diverses sessions per canviar-ne el tipus o amagar-les totes alhora.', scene: 'import' },
      { id: 'letters', title: 'Bústia', text: 'L’autor envia una carta amb cada versió. Si respons, la llegeix i et contesta. I cada setmana, una carta sobre les teves dades.', scene: 'letters' },
    ] },
    { id: 'ai', name: 'Enviar a la IA', title: 'Aprofita les subscripcions que ja tens. Sense cost addicional.', lead: 'Tria les dates i els teus registres es reuneixen en un sol fitxer. Comparteix-lo amb la IA que fas servir, continua la conversa i recupera’n l’esborrany.', points: [
      { id: 'providers', title: 'Vuit opcions', text: 'ChatGPT, Claude, Gemini, Kimi, DeepSeek, Doubao, Grok i Qwen. Fes servir els comptes i les quotes que ja tens.', scene: 'ai' },
      { id: 'prompt', title: 'La pregunta és teva', text: 'Canvia la pregunta predefinida o escriu-ne una de nova.', scene: 'prompt' },
      { id: 'events', title: 'El context importa', text: 'Apunta un refredat, un viatge o una setmana intensa de feina perquè la IA entengui millor els alts i baixos.', scene: 'events' },
      { id: 'autopaste', title: 'Automàtic · Windows', text: 'Enganxa i envia per tu, comprovant la finestra a cada pas. Desactivat per defecte.', scene: 'autopaste' },
    ] },
    { id: 'ai-plan', name: 'Pla d’entrenament', title: 'Ajusta’l a l’ordinador. Entrena amb el rellotge.', lead: 'Explica a la IA com et trobes i et prepararà la setmana. Enganxa el pla, ajusta’l al teu gust i envia’l directament al rellotge.', points: [
      { id: 'receive', title: 'Enganxa’l amb un toc', text: 'De la conversa a l’esborrany: copia’l i tindràs el pla setmanal a punt.', scene: 'receive' },
      { id: 'edit', title: 'Tu decideixes', text: 'Arrossega per intercanviar dos dies, obre cada jornada i ajusta pas a pas la durada i la intensitat. Mantén premut per enviar-ho al rellotge.', scene: 'plan-edit' },
      { id: 'templates', title: 'Plantilles i importació', text: 'Desa’l com a plantilla per tornar a entrenar més endavant. També pots importar fitxers .zwo i entrenaments .fit.', scene: 'templates' },
      { id: 'easy', title: 'Avui toca afluixar', text: 'Si avui tens sèries programades i la recuperació és més baixa del que és habitual, canvia-les per un entrenament suau amb un toc. Revisa el canvi i confirma l’enviament.', scene: 'easy' },
    ] },
  ],
  records: {
    sleep: { title: 'Son', text: 'Des de les fases d’una nit fins a l’evolució dels darrers set dies. Obre-ho i explora-ho.' },
    workouts: { title: 'Entrenaments', text: 'Descobreix la sessió completa i compara-la amb les anteriors.' },
  },
  settings: {
    title: 'Configuració',
    lead: 'Explora les targetes grans d’una en una; les petites s’apilen com una baralla. Compte, sincronització, visualització i gestió de dades a un toc de distància.',
    summaryTitle: 'Els detalls són a Configuració.',
    summaryLead: 'Quinze opcions essencials, reunides en una sola baralla.',
    items: [
      { id: 'sync', title: 'Sincronització automàtica', text: 'Desactivada, 15, 30 o 60 minuts. Tria la freqüència.', icon: 'auto-sync' },
      { id: 'retention', title: 'Deu anys, aquí', text: 'Recupera fins a deu anys d’historial i conserva’l en aquest ordinador. L’historial queda guardat encara que el núvol deixi de mostrar les dades antigues.', icon: 'database' },
      { id: 'data', title: 'Cobertura de dades', text: 'Consulta amb claredat quines dades es poden sincronitzar i quines no.', icon: 'overview' },
      { id: 'mcp', title: 'MCP', text: 'Eines locals com Claude Code i Codex poden consultar directament les dades. Per enviar plans cal una autorització addicional.', icon: 'structured-data' },
      { id: 'formats', title: 'Quatre formats', text: 'JSON · CSV · GPX, i també FIT a la pàgina d’entrenaments.', icon: 'document' },
      { id: 'units', title: 'Unitats', text: 'Quilòmetres o milles. La distància i el ritme canvien alhora.', icon: 'settings' },
      { id: 'time', title: 'Hora', text: 'Segons la regió o en format de 12 o 24 hores.', icon: 'auto-sync' },
      { id: 'date', title: 'Format de data', text: 'El dia, el mes i l’any segons els teus costums.', icon: 'document' },
      { id: 'scale', title: 'Escala de la interfície', text: 'Fes la finestra més gran o més petita al teu gust.', icon: 'overview' },
      { id: 'backup', title: 'Instantànies i restauració', text: 'Desa instantànies de la base de dades i restaura-les quan ho necessitis.', icon: 'database' },
      { id: 'api', title: 'API local', text: 'Lligada a 127.0.0.1. Accés de només lectura, protegit amb un token.', icon: 'structured-data' },
      { id: 'privacy', title: 'Privadesa i seguretat', text: 'El sistema protegeix les credencials. Els tokens no s’escriuen mai als registres.', icon: 'browser-login' },
      { id: 'filename', title: 'Noms dels fitxers', text: 'Tu decideixes com s’anomenen els fitxers preparats per a la IA.', icon: 'document' },
      { id: 'folder', title: 'Emporta-te’l', text: 'Les dades són en una carpeta d’aquest ordinador, i pots exportar en un sol JSON les puntuacions, els plans i les tasques d’IA que hi has escrit.', icon: 'database' },
      { id: 'language', title: 'Catorze idiomes', text: 'Xinès simplificat i tradicional, anglès, espanyol i més. Canvia d’idioma quan vulguis.', icon: 'profile' },
    ],
  },
  nav: [
    { label: 'Coneix ZeppBridge', links: [{ id: 'motion', label: 'Disseny' }, { id: 'connection', label: 'Connexió' }, { id: 'records', label: 'Claredat' }, { id: 'journal', label: 'Arxiu' }] },
    { label: 'De les dades a l’acció', links: [{ id: 'ai', label: 'Enviar a la IA' }, { id: 'ai-plan', label: 'Pla d’entrenament' }, { id: 'record-sleep', label: 'Son i entrenaments' }] },
    { label: 'A la teva manera', links: [{ id: 'connect', label: 'Configuració' }, { id: 'set-mcp', label: 'MCP' }, { id: 'set-api', label: 'API local' }] },
  ],
  demoPrompt: 'Dimecres vinent no tinc temps. Deixa una sessió d’intervals i programa la resta com a entrenaments suaus.',
};

export default pack;
