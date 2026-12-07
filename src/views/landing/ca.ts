import type { LandingPack } from '../../composables/useLandingLocale';

const pack: LandingPack = {
  meta: {
    title: 'ZeppBridge · El teu rellotge registra. El teu arxiu, només teu.',
    description: 'Desa localment les dades d’Amazfit i Zepp. Prova la demostració interactiva o descarrega la versió pública estable. Gratuït i de codi obert.',
    ogTitle: 'ZeppBridge · El teu rellotge registra. El teu arxiu, només teu.',
    ogDescription: 'Desa localment les dades d’Amazfit i Zepp. Prova la demostració interactiva o descarrega la versió pública estable. Gratuït i de codi obert.',
  },
  copy: {
    nav: {
      home: 'Inici de ZeppBridge',
      site: 'Navegació del lloc',
      demo: 'Demostració',
      ai: 'Enviar a la IA',
      privacy: 'Privadesa',
      download: 'Descarregar la versió pública',
      github: 'GitHub',
      language: 'Idioma',
      toDark: 'Canviar al tema fosc',
      toLight: 'Canviar al tema clar',
      connect: 'Connectar',
      faq: 'Preguntes freqüents',
    },
    downloads: {
      windows: {
        label: 'Descarregar per a Windows',
        hint: 'Instal·lador x64',
        msi: 'MSI per a desplegaments gestionats',
      },
      macos: {
        label: 'Descarregar per a macOS',
        hint: 'Apple Silicon',
      },
      linux: {
        label: 'Linux',
        previewBadge: 'Experimental',
        note: 'La CI genera paquets deb, rpm, AppImage i Flatpak, però encara ningú no ha provat tot el procés d’inici de sessió i el clauer en un escriptori Linux real. Si trobes cap problema, obre una incidència.',
      },
      status: {
        loading: 'Cercant l’instal·lador més recent',
        ready: 'Descarregar directament',
        fallback: 'S’obrirà la pàgina GitHub Releases perquè puguis triar l’instal·lador',
      },
    },
    sample: 'Mostra',
    hero: {
      eyebrow: 'Gratuït · Codi obert · Arxiu local de salut',
      titleLead: 'Les teves dades de salut.',
      titleAccent: 'Al teu ordinador.',
      lead: 'Desa a l’ordinador la freqüència cardíaca, el son i els entrenaments d’Amazfit que hi ha al núvol de Zepp. Revisa l’historial, deixa buits els períodes sense dades i exporta només el que triïs.',
      github: 'Veure el codi a GitHub',
      meta: 'Gratuït · Windows 10 / 11 · macOS (Apple Silicon) · Linux',
      devices: 'Dispositius Amazfit; les mètriques varien segons el model',
      stage: {
        hint: 'Obrir la mostra',
        note: 'L’aplicació real amb dades sintètiques, sense connectar el teu compte.',
        loading: 'S’està obrint l’aplicació…',
        exit: 'Sortir de la demostració',
        unavailable: 'La demostració no està disponible. Pots llegir les seccions o consultar el codi.',
      },
      demo: 'Veure la mostra',
      edition: 'ZeppBridge 3 · Dades sintètiques de mostra. Descarrega la darrera versió estable per fer servir les teves dades.',
    },
    handoff: {
      chat: 'Conversa amb la IA',
      you: 'Tu',
      file: 'ZeppBridge darrers 14 dies.md',
      prompt: 'Organitza aquesta mostra sintètica. Enumera les fonts, les dates i els camps absents, sense fer valoracions de salut.',
      answer: 'El fitxer ordena per data les dades de son i els entrenaments. Els períodes sense mesuraments continuen buits. Abans de comparar-los, comprova que les fonts i la cobertura siguin les mateixes; aquests registres no expliquen les causes dels canvis.',
      note: 'Conversa sintètica. Aquesta pàgina no envia fitxers ni es connecta a cap IA. Quan la facis servir de debò, tu decideixes si comparteixes contingut amb un servei extern.',
      close: 'Tancar',
    },
    privacy: {
      kicker: 'Dades i privadesa',
      heading: 'El teu arxiu és local. Els seus camins, clars.',
      lead: 'La sincronització llegeix els registres de Zepp i els desa a l’ordinador. La IA externa és un camí separat que tries expressament.',
      nodes: {
        watch: 'Rellotge i aplicació Zepp',
        cloud: 'Núvol de Zepp',
        computer: 'Arxiu local de salut',
        export: 'La IA externa que triïs',
      },
      flowNote: 'El rellotge puja les dades mitjançant l’aplicació mòbil Zepp. El lloc web no emmagatzema el teu arxiu de salut.',
      exportNote: 'Exportació opcional · Revisa i envia-ho tu',
      services: {
        title: 'Serveis web amb funcions limitades',
        copy: 'L’autorització oficial i la renovació dels tokens fan servir serveis web. Les actualitzacions consulten les versions. Els informes de problemes envien diagnòstics limitats després que ho confirmis, sense dades de salut.',
      },
      docs: 'Veure els límits de les dades',
      points: [
        {
          title: 'Credencials protegides pel sistema',
          copy: 'Per defecte es fa servir la caixa forta del sistema. Algunes plataformes permeten triar un fitxer amb una altra protecció.',
        },
        {
          title: 'Local no vol dir xifrat',
          copy: 'La base de dades de salut no està xifrada per defecte. Fes servir comptes de sistema separats i protegeix les còpies.',
        },
        {
          title: 'Tu inicies l’exportació',
          copy: 'Els paquets per a la IA es preparen i s’anonimitzen localment. En enviar-los, s’hi apliquen les normes del destinatari. Les exportacions i les còpies completes contenen informació diferent.',
        },
      ],
    },
    connect: {
      kicker: 'Connectar els teus registres',
      heading: 'Comença amb l’autorització oficial',
      lead: 'Un camí habitual. Les alternatives avançades afegeixen altres camps.',
      recommended: 'Opció recomanada',
      advanced: 'Alternatives avançades',
      edition: 'Aquests són els camins de la versió 3 actual. Consulta les notes de la versió pública estable per veure’n els requisits i les funcions.',
      docs: 'Guia de connexió',
      paths: [
        {
          title: 'Autorització oficial de Zepp',
          copy: 'Obre la pàgina d’autorització de Zepp al navegador i inicia la sessió com de costum.',
          detail: 'Llegeix les dades de son, freqüència cardíaca, passos, entrenaments, PAI i pes disponibles al teu compte.',
        },
        {
          title: 'Connexió de dades avançades',
          copy: 'Afegeix-la per accedir a VFC, oxigen a la sang, estrès o recuperació.',
          detail: 'Accés amb correu electrònic o telèfon. Els camps són diferents i no tots els dispositius els mesuren o els retornen.',
        },
        {
          title: 'Credencials manuals',
          copy: 'Per a qui coneix l’API i ha obtingut credencials legítimament per una via que controla.',
          detail: 'Introdueix el token, l’identificador d’usuari i l’adreça regional. No importis mai tokens d’origen desconegut ni els publiquis.',
        },
      ],
      note: 'Els camps depenen del dispositiu, dels registres al núvol i de la connexió. Una resposta buida no demostra que no hi hagi compatibilitat. Són alternatives, no tres passos obligatoris.',
    },
    final: {
      kicker: 'Descarrega · Versió pública estable',
      heading: 'Desa’n una còpia a l’ordinador',
      lead: 'Gratuït i de codi obert. Fes servir el teu compte de Zepp; no en necessites cap de ZeppBridge.',
      docs: 'Instal·lació i notes de la versió',
      facts: {
        channel: 'La descàrrega ofereix la darrera versió estable de ZeppBridge 3. La demostració fa servir dades sintètiques; consulta les notes per veure els canvis de cada versió.',
        systems: 'Windows 10 / 11 x64 · macOS Apple Silicon · Linux x86_64',
        ai: 'Consultar i exportar no requereix IA. Tu tries el servei extern i el compte.',
        windows: 'Windows: els instal·ladors encara no tenen una signatura de confiança. Pot aparèixer un avís de publicador desconegut o de SmartScreen. Comprova que provingui de la font oficial.',
        macos: 'macOS: les versions no tenen signatura ni notarització. El primer inici es pot bloquejar; segueix les instruccions del projecte.',
      },
    },
    footer: {
      tagline: 'Un pont local per a les dades d’Amazfit i Zepp.',
      disclaimer: 'ZeppBridge és un projecte independent de codi obert que participa en el programa Zepp Developer Partner; no és un producte oficial de Zepp. Les marques Zepp i Amazfit pertanyen als seus titulars.',
      source: 'Codi font',
    },
    faq: {
      heading: 'Abans de començar',
      lead: 'Sis preguntes freqüents. La documentació explica els detalls i les diferències entre versions.',
      docs: 'Documentació del projecte',
      items: [
        {
          question: 'Quins comptes necessito?',
          answer: 'Per sincronitzar, necessites el teu compte de Zepp i l’aplicació mòbil Zepp. No cal cap compte addicional de ZeppBridge. La mostra no requereix iniciar la sessió.',
        },
        {
          question: 'El meu dispositiu i les mètriques són compatibles?',
          answer: 'Els camps depenen del que s’hagi mesurat, del que Zepp hagi conservat i de la connexió. No es garanteix que tots els models ofereixin totes les mètriques.',
        },
        {
          question: 'El puc fer servir sense connexió?',
          answer: 'Pots consultar i exportar els registres desats. Per iniciar la sessió, sincronitzar i cercar actualitzacions cal connexió a Internet. El rellotge continua fent servir l’aplicació Zepp.',
        },
        {
          question: 'Un buit vol dir zero?',
          answer: 'No. Sense mostra, sense sincronitzar i sense descodificar són estats diferents. Mai no es completen amb zero, una lectura anterior o una estimació.',
        },
        {
          question: 'He de fer servir una IA?',
          answer: 'No. L’exportació es prepara localment. La IA només rep contingut quan l’hi enganxes o el puges. Revisa’n l’abast, l’anonimització i la privadesa.',
        },
        {
          question: 'La descàrrega és igual que la demostració?',
          answer: 'La demostració mostra ZeppBridge 3 amb dades sintètiques. La descàrrega ofereix la darrera versió estable. Consulta les notes de la versió i la compatibilitat del dispositiu abans d’enviar-hi un pla.',
        },
      ],
    },
    rebuild: {
      featuresHeading: 'El teu temps, en els registres que conserves.',
      featuresLead: 'Son, freqüència cardíaca, esport i plans. Descobreix el teu arxiu pas a pas.',
      demoHeading: 'Prova-ho abans de descarregar-ho',
      demoLead: 'La interfície real de la versió 3 amb mostres sintètiques. Sense iniciar la sessió ni accedir a les teves dades personals.',
      mobileHint: 'És una aplicació d’escriptori. Al mòbil la pots veure a pantalla completa; per interactuar-hi, fes servir un ordinador.',
      fullscreen: 'Veure la demostració d’escriptori a pantalla completa',
      retry: 'Tornar a carregar la demostració',
      play: 'Reproduir la demostració',
      pause: 'Posar en pausa la demostració',
      mediaNote: 'Versió 3 · Mostra sintètica · Enregistrada amb el tema fosc',
      moreConnections: 'Més maneres de connectar',
      partner: 'Programa Zepp Developer Partner',
      disclaimer: 'ZeppBridge és un projecte independent de codi obert que participa en el programa Zepp Developer Partner; no és un producte oficial de Zepp. Les marques Zepp i Amazfit pertanyen als seus titulars.',
      docsHeading: 'Comença per aquí.',
      guide: 'Instal·lació i guia',
      versions: 'Versions i novetats',
      community: 'Codi i comunitat',
      privacyDoc: 'Dades i privadesa',
      star: 'Et sembla útil? Una estrella a GitHub ajuda que altres persones el descobreixin.',
      dismiss: 'Tancar',
      nav: [
        'Funcions',
        'Dades i privadesa',
        'Provar',
        'Guia',
      ],
      title: [
        'Les teves dades de salut.',
        'Al teu ordinador.',
      ],
      stories: [
        {
          eyebrow: 'Arxiu local',
          title: 'Una còpia local dels teus registres',
          body: 'Connecta el teu compte de Zepp i desa els registres disponibles al núvol. Pots consultar sense connexió les dades sincronitzades.',
          bullets: [
            'Dades sincronitzades disponibles sense connexió',
            'Consultar les fonts i la cobertura',
          ],
        },
        {
          eyebrow: 'Historial del son',
          title: 'Un lloc per a cada nit',
          body: 'Revisa la durada i les fases de cada nit. Les nits sense mesuraments continuen buides; aquestes dades no substitueixen un diagnòstic mèdic.',
          bullets: [
            'Historial nocturn i fases',
            'No s’omplen les nits sense dades',
          ],
        },
        {
          eyebrow: 'Freqüència cardíaca i buits',
          title: 'Sense mesurament, sense valor',
          body: 'Les mostres absents no s’omplen mai amb zero, un valor anterior o una estimació. No sincronitzat i no mesurat són estats diferents.',
          bullets: [
            'Es conserven els buits de les gràfiques',
            'No s’inventen valors ni zeros',
          ],
        },
        {
          eyebrow: 'Esport i entrenament',
          title: 'Conserva el recorregut dels teus entrenaments',
          body: 'Consulta les activitats, els detalls i les tendències. Les mètriques depenen del dispositiu i de les dades sincronitzades; comprova’n la cobertura abans de comparar-les.',
          bullets: [
            'Detalls i tendències esportives',
            'Fer servir els registres disponibles',
          ],
        },
        {
          eyebrow: 'Enviar a la IA',
          title: 'Tria l’abast i el destinatari',
          body: 'A la mostra v3 tries les dades i les dates i revises l’exportació. Es prepara localment; una IA externa només rep el contingut quan l’hi envies.',
          bullets: [
            'Triar dates i dades',
            'Revisar-ho abans d’enviar-ho',
          ],
        },
        {
          eyebrow: 'Revisió de plans',
          title: 'Revisa-ho abans de continuar',
          body: 'Importa i revisa plans d’entrenament a ZeppBridge 3. L’enviament d’un pla al rellotge depèn de la compatibilitat del dispositiu i de les comprovacions corresponents.',
          bullets: [
            'Vista setmanal i revisió diària',
            'Enviament segons el dispositiu i la validació',
          ],
        },
        {
          eyebrow: 'Configuració',
          title: 'Tria el ritme del teu arxiu',
          body: 'Explora les opcions de sincronització, conservació i interfícies locals. Els controls poden variar segons la versió; comprova per a què serveixen abans d’activar-los.',
          bullets: [
            'Sincronització i conservació',
            'Tu actives les interfícies locals',
          ],
        },
      ],
      learnFeatures: 'Veure les funcions',
      languageFallback: 'No s’ha pogut carregar l’idioma. Es mostra l’anglès; torna a seleccionar l’idioma.',
    },
  },
};

export default pack;
