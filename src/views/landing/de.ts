import type { LandingPack } from '../../composables/useLandingLocale';

const pack: LandingPack = {
  "meta": {
    "title": "ZeppBridge · Deine Uhr zeichnet auf. Dein eigenes Archiv.",
    "description": "Speichere Amazfit- und Zepp-Daten in einem lokalen Archiv. Probiere die interaktive Demo aus oder lade die öffentliche stabile Version herunter. Kostenlos und quelloffen.",
    "ogTitle": "ZeppBridge · Deine Uhr zeichnet auf. Dein eigenes Archiv.",
    "ogDescription": "Speichere Amazfit- und Zepp-Daten in einem lokalen Archiv. Probiere die interaktive Demo aus oder lade die öffentliche stabile Version herunter. Kostenlos und quelloffen."
  },
  "copy": {
    "nav": {
      "home": "ZeppBridge Startseite",
      "site": "Website-Navigation",
      "demo": "Demo",
      "ai": "An die KI",
      "privacy": "Datenschutz",
      "download": "Öffentliche Version",
      "github": "GitHub",
      "language": "Sprache",
      "toDark": "Zum dunklen Design",
      "toLight": "Zum hellen Design",
      "connect": "Verbinden",
      "faq": "Häufige Fragen"
    },
    "downloads": {
      "windows": {
        "label": "Für Windows laden",
        "hint": "x64-Installer",
        "msi": "MSI für verwaltete Installationen"
      },
      "macos": {
        "label": "Für macOS laden",
        "hint": "Apple Silicon"
      },
      "linux": {
        "label": "Linux",
        "previewBadge": "Experimentell",
        "note": "deb, rpm, AppImage und Flatpak baut die CI, aber Anmeldung und Schlüsselbund hat noch niemand auf einem echten Linux-Desktop komplett getestet. Probleme? Mach ein Issue auf."
      },
      "status": {
        "loading": "Neuestes Installationspaket wird gesucht",
        "ready": "Klick lädt direkt herunter",
        "fallback": "Öffnet GitHub Releases, dort wählst du das Paket"
      }
    },
    "sample": "Beispiel",
    "hero": {
      "eyebrow": "Kostenlos · Quelloffen · Lokales Gesundheitsarchiv",
      "titleLead": "Deine Gesundheitsdaten.",
      "titleAccent": "Auf deinem Computer.",
      "lead": "Speichere Amazfit-Puls, Schlaf und Training aus der Zepp-Cloud auf deinem Computer. Lies deinen Verlauf, erhalte Lücken und exportiere nach Bedarf.",
      "github": "Quellcode auf GitHub ansehen",
      "meta": "Kostenlos · Windows 10 / 11 · macOS (Apple Silicon) · Linux",
      "devices": "Amazfit-Geräte; Messwerte unterscheiden sich je Modell",
      "stage": {
        "hint": "Beispiel öffnen",
        "note": "Die echte Anwendung mit synthetischen Daten, ohne Verbindung zu deinem Konto.",
        "loading": "App wird geöffnet…",
        "exit": "Demo verlassen",
        "unavailable": "Die Demo ist nicht verfügbar. Erklärungen und Quellcode bleiben zugänglich."
      },
      "demo": "Beispiel ansehen",
      "edition": "ZeppBridge 3 · Synthetische Beispieldaten. Lade die neueste stabile Version herunter, um deine eigenen Daten zu verwenden."
    },
    "handoff": {
      "chat": "KI-Chat",
      "you": "Du",
      "file": "ZeppBridge letzte 14 Tage.md",
      "prompt": "Ordne dieses synthetische Beispiel. Liste Quellen, Daten und fehlende Felder ohne Gesundheitsurteile.",
      "answer": "Die Datei ordnet Schlaf und Training nach Datum. Nicht gemessene Zeiträume bleiben leer. Prüfe Quellen und Abdeckung vor Vergleichen; diese Daten erklären keine Ursache einer Veränderung.",
      "note": "Synthetischer Beispieldialog. Diese Seite sendet keine Datei und verbindet sich mit keiner KI. Im echten Einsatz entscheidest du über die Weitergabe.",
      "close": "Schließen"
    },
    "privacy": {
      "kicker": "Daten und Privatsphäre",
      "heading": "Dein Archiv bleibt lokal. Seine Wege sind klar.",
      "lead": "Die normale Synchronisierung liest Zepp-Daten auf deinen Computer. Eine externe KI ist ein eigener Weg, den du bewusst wählst.",
      "nodes": {
        "watch": "Uhr und Zepp-App",
        "cloud": "Zepp-Cloud",
        "computer": "Lokales Gesundheitsarchiv",
        "export": "Deine gewählte externe KI"
      },
      "flowNote": "Die Uhr lädt zuerst über die Zepp-Handy-App hoch. Die Website speichert das Gesundheitsarchiv nicht.",
      "exportNote": "Optionaler Export · Selbst prüfen und absenden",
      "services": {
        "title": "Website-Dienste mit begrenzten Aufgaben",
        "copy": "Offizielle Autorisierung und Token-Erneuerung nutzen Website-Dienste. Updates lesen Versionsinformationen. Freiwillige Problemberichte senden nach Bestätigung begrenzte Diagnosedaten ohne Gesundheitswerte."
      },
      "docs": "Vollständige Datengrenzen lesen",
      "points": [
        {
          "title": "Zugangsdaten im Systemtresor",
          "copy": "Standard ist der Tresor des Betriebssystems. Einige Plattformen bieten bewusst wählbare Dateispeicherung mit anderem Schutz."
        },
        {
          "title": "Lokal bedeutet nicht verschlüsselt",
          "copy": "Die Gesundheitsdatenbank ist standardmäßig unverschlüsselt. Nutze getrennte Systemkonten und schütze Sicherungen."
        },
        {
          "title": "Du startest den Export",
          "copy": "KI-Pakete werden lokal erstellt und bereinigt. Nach dem Absenden gelten die Regeln des Empfängers. Normale Exporte und vollständige Sicherungen unterscheiden sich."
        }
      ]
    },
    "connect": {
      "kicker": "Deine Aufzeichnungen verbinden",
      "heading": "Beginne mit der offiziellen Autorisierung",
      "lead": "Ein üblicher Weg. Erweiterte Verbindungen liefern weitere Felder.",
      "recommended": "Empfohlener Einstieg",
      "advanced": "Erweiterte Alternativen",
      "edition": "Diese Wege gelten für die aktuelle v3. Zugänge und Funktionen der öffentlichen stabilen Version stehen in ihren Versionshinweisen.",
      "docs": "Verbindungsanleitung",
      "paths": [
        {
          "title": "Offizielle Zepp-Autorisierung",
          "copy": "Öffne Zepps Autorisierungsseite im eigenen Browser und melde dich wie gewohnt an.",
          "detail": "Liest verfügbaren Schlaf, Puls, Schritte, Training, PAI und Gewicht aus deinem Konto."
        },
        {
          "title": "Erweiterte Datenverbindung",
          "copy": "Ergänze sie für HRV, Blutsauerstoff, Stress oder Bereitschaft.",
          "detail": "Anmeldung mit E-Mail oder Telefon. Die Felder unterscheiden sich; nicht jedes Gerät misst oder liefert sie."
        },
        {
          "title": "Manuelle Zugangsdaten",
          "copy": "Für API-erfahrene Personen mit rechtmäßig selbst beschafften Zugangsdaten.",
          "detail": "Token, Benutzer-ID und regionale Adresse eingeben. Nie unbekannte Tokens importieren oder veröffentlichen."
        }
      ],
      "note": "Gerät, Cloud-Aufzeichnungen und Verbindung bestimmen die Felder. Eine leere Antwort beweist keine fehlende Unterstützung. Es sind Alternativen, nicht drei Pflichtschritte."
    },
    "final": {
      "kicker": "Download · Öffentliche stabile Version",
      "heading": "Eine Kopie auf deinem eigenen Computer",
      "lead": "Kostenlos und quelloffen. Dein Zepp-Konto genügt; kein zusätzliches ZeppBridge-Konto.",
      "docs": "Installation und Versionshinweise",
      "facts": {
        "channel": "Die Downloads bieten die neueste stabile Version von ZeppBridge 3. Die Demo verwendet synthetische Daten. Versionsänderungen findest du in den Versionshinweisen.",
        "systems": "Windows 10 / 11 x64 · macOS Apple Silicon · Linux x86_64",
        "ai": "Lesen und Exportieren benötigen keine KI. Dienst und Konto für eine externe KI wählst du selbst.",
        "windows": "Windows: Noch keine vertrauenswürdige Codesignatur. Unbekannter-Herausgeber- oder SmartScreen-Warnungen sind möglich. Prüfe die offizielle Quelle.",
        "macos": "macOS: Nicht signiert oder notarisiert. Der erste Start kann blockiert werden; folge der Projektanleitung."
      }
    },
    "footer": {
      "tagline": "Eine lokale Brücke für Amazfit- und Zepp-Daten.",
      "disclaimer": "ZeppBridge ist ein unabhängiges Open-Source-Projekt im Zepp Developer Partner-Programm, kein offizielles Zepp-Produkt. Die Marken Zepp und Amazfit gehören ihren Inhabern.",
      "source": "Quellcode"
    },
    "faq": {
      "heading": "Vor dem Einstieg",
      "lead": "Sechs häufige Fragen. Details und Versionsunterschiede stehen in der Dokumentation.",
      "docs": "Projektdokumentation",
      "items": [
        {
          "question": "Welche Konten brauche ich?",
          "answer": "Die Synchronisierung benötigt dein Zepp-Konto und die Zepp-Handy-App. Kein zusätzliches ZeppBridge-Konto. Das Beispiel braucht keine Anmeldung."
        },
        {
          "question": "Werden Gerät und Messwerte unterstützt?",
          "answer": "Felder hängen von Messungen, Cloud-Aufbewahrung und Verbindung ab. Kein Modell wird mit allen Messwerten zugesichert."
        },
        {
          "question": "Ist Offline-Nutzung möglich?",
          "answer": "Gespeicherte Einträge lassen sich offline lesen und exportieren. Anmeldung, neue Synchronisierung und Updates benötigen Netzwerk. Die Uhr nutzt weiter die Zepp-App."
        },
        {
          "question": "Bedeutet eine Lücke null?",
          "answer": "Nein. Nicht gemessen, nicht synchronisiert und nicht decodiert sind verschieden. Fehlendes wird nie mit null, alten Werten oder Schätzungen gefüllt."
        },
        {
          "question": "Muss ich eine KI verwenden?",
          "answer": "Nein. Exporte entstehen lokal. Eine KI erhält Inhalte erst beim Einfügen oder Hochladen. Prüfe Umfang, Bereinigung und Datenschutz."
        },
        {
          "question": "Entspricht der Download dem Beispiel?",
          "answer": "Die Demo zeigt ZeppBridge 3 mit synthetischen Daten. Die Downloads bieten die neueste stabile Version. Prüfe vor dem Übertragen eines Plans die Versionshinweise und die Kompatibilität deines Geräts."
        }
      ]
    },
    "rebuild": {
      "featuresHeading": "Deine Zeit, in deinen Aufzeichnungen.",
      "featuresLead": "Schlaf, Herzfrequenz, Sport und Pläne. Entdecke dein Archiv Abschnitt für Abschnitt.",
      "demoHeading": "Vor dem Download selbst ausprobieren",
      "demoLead": "Die echte V3-Oberfläche mit synthetischen Beispielen. Ohne Anmeldung oder Zugriff auf persönliche Daten.",
      "mobileHint": "Dies ist eine Desktop-App. Am Handy im Vollbild ansehen; für die Bedienung einen Computer verwenden.",
      "fullscreen": "Desktop-Demo im Vollbild ansehen",
      "retry": "Demo erneut laden",
      "play": "Demo abspielen",
      "pause": "Demo pausieren",
      "mediaNote": "V3 · Synthetisches Beispiel · Im dunklen Design aufgenommen",
      "moreConnections": "Weitere Verbindungswege",
      "partner": "Zepp Developer Partner-Programm",
      "disclaimer": "ZeppBridge ist ein unabhängiges Open-Source-Projekt im Zepp Developer Partner-Programm, kein offizielles Zepp-Produkt. Die Marken Zepp und Amazfit gehören ihren Inhabern.",
      "docsHeading": "Hier geht es los.",
      "guide": "Einrichtung und Anleitung",
      "versions": "Versionen und Änderungen",
      "community": "Quellcode und Community",
      "privacyDoc": "Daten und Datenschutz",
      "star": "Hilfreich? Mit einem Stern auf GitHub können andere das Projekt finden.",
      "dismiss": "Schließen",
      "nav": [
        "Funktionen",
        "Daten & Datenschutz",
        "Ausprobieren",
        "Anleitung"
      ],
      "title": [
        "Deine Gesundheitsdaten.",
        "Auf deinem Computer."
      ],
      "stories": [
        {
          "eyebrow": "Lokales Archiv",
          "title": "Eine lokale Kopie deiner Aufzeichnungen",
          "body": "Verbinde dein Zepp-Konto und speichere vorhandene Cloud-Daten auf dem Computer. Synchronisierte Einträge bleiben offline lesbar.",
          "bullets": [
            "Synchronisierte Daten offline ansehen",
            "Quellen und Abdeckung prüfen"
          ]
        },
        {
          "eyebrow": "Schlafverlauf",
          "title": "Jede Nacht bekommt ihren Platz",
          "body": "Durchsuche Schlafaufzeichnungen mit Dauer und Phasen. Nicht gemessene Nächte bleiben leer; Aufzeichnungen ersetzen keine medizinische Diagnose.",
          "bullets": [
            "Nächte und Schlafphasen ansehen",
            "Ungemessene Nächte bleiben leer"
          ]
        },
        {
          "eyebrow": "Puls & Lücken",
          "title": "Keine Messung, kein Wert",
          "body": "Fehlende Daten werden nie mit null, einem früheren Wert oder einer Schätzung ergänzt. Noch nicht synchronisiert ist etwas anderes als nicht gemessen.",
          "bullets": [
            "Lücken bleiben in der Kurve",
            "Fehlende Werte werden nicht null"
          ]
        },
        {
          "eyebrow": "Sport & Training",
          "title": "Bewahre den Verlauf deines Trainings",
          "body": "Prüfe Sportaufzeichnungen, Details und Trends. Verfügbare Werte hängen von Gerät und synchronisierten Daten ab; prüfe die Abdeckung vor Vergleichen.",
          "bullets": [
            "Trainingsdetails und Trends",
            "Vorhandene Aufzeichnungen nutzen"
          ]
        },
        {
          "eyebrow": "KI-Übergabe",
          "title": "Wähle Umfang und Empfänger",
          "body": "Im v3-Beispiel wählst du Daten und Zeitraum und prüfst den Export. Er wird lokal vorbereitet; eine externe KI erhält ihn erst, wenn du den Inhalt absendest.",
          "bullets": [
            "Zeitraum und Daten wählen",
            "Vor dem Senden selbst prüfen"
          ]
        },
        {
          "eyebrow": "Planprüfung",
          "title": "Vor dem nächsten Schritt prüfen",
          "body": "Importiere und prüfe Trainingspläne in ZeppBridge 3. Ob ein Plan an deine Uhr übertragen werden kann, hängt von Geräteunterstützung und Kompatibilitätsprüfungen ab.",
          "bullets": [
            "Wochenansicht und Tagesprüfung",
            "Übertragung abhängig von Geräteprüfung"
          ]
        },
        {
          "eyebrow": "Archiveinstellungen",
          "title": "Bestimme den Rhythmus deines Archivs",
          "body": "Erkunde Synchronisierung, Aufbewahrung und lokale Schnittstellen. Einstellungen können je Version abweichen; prüfe ihren Zweck vor dem Aktivieren.",
          "bullets": [
            "Sync und Aufbewahrung steuern",
            "Lokale Schnittstellen selbst aktivieren"
          ]
        }
      ],
      "learnFeatures": "Funktionen entdecken",
      "languageFallback": "Die Sprache konnte nicht geladen werden. Englisch wird angezeigt; wähle die Sprache erneut."
    }
  }
};

export default pack;
