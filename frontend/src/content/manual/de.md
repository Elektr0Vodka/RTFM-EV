<!-- id: overview -->

## Überblick

RTFM-EV ist eine Weboberfläche für MeshCore-Mesh-Funkgeräte. Ein kleiner Server verbindet sich mit deinem Companion-Funkgerät (über Serial, TCP oder BLE), und du bedienst ihn aus jedem Browser in deinem Netzwerk. Es ist ein Fork von RemoteTerm: Alles, was RemoteTerm als Live-Terminal für ein Funkgerät kann, bleibt erhalten, und dazu kommt ein längeres Gedächtnis. Die Serverdatenbank ist die maßgebliche Datenquelle, sodass ein dauerhaft verbundenes Funkgerät eine lokale Geschichte des Mesh aufbaut, die du durchsuchen und auswerten kannst.

Was du damit tun kannst:

- Direktnachrichten und Kanalnachrichten senden und empfangen, mit Reaktionen, Antworten, Emoji und Standortfreigabe.
- Mehr Kontakte und Kanäle verwalten, als das Funkgerät speichern kann. Pakete werden auf dem Server entschlüsselt, daher gelten die Grenzen des Funkgeräts nicht für das, was du beobachten kannst.
- Repeater und Room-Server über ein Dashboard verwalten.
- Das Mesh mit einer Karte, einer Paketvisualisierung, Zustands- und Trendansichten und einem durchsuchbaren Paketverlauf erkunden.
- Daten an MQTT, Home Assistant, Webhooks und mehr weiterleiten.

Zwei Dinge vorab:

- **Die App verwaltet dein Funkgerät.** Sobald ein Funkgerät verbunden ist, werden seine Kontakte und Kanäle in die App übernommen, und die App entscheidet, welche Kontakte auf dem Funkgerät geladen bleiben. Deshalb passt sie schlecht, wenn du oft Funkgeräte wechselst und jedes seinen eigenen Zustand behalten soll. Nur der Verlauf von Akku, Grundrauschen und Sendezeit wird pro Funkgerät gespeichert (siehe Funkgerät wechseln).
- **Nutze die App nur in einem vertrauenswürdigen Netzwerk.** Es gibt keine Benutzerkonten. Wer die Seite erreicht, kann sie benutzen. Die optionale HTTP-Basic-Authentifizierung ist nur eine grobe Hürde und gehört immer zusammen mit HTTPS.

<!-- id: getting-started -->

## Erste Schritte

### Funkgerät verbinden

Der Server verbindet sich mit genau einem Funkgerät über genau eine Verbindungsart. Die wählst du beim Start des Servers mit Umgebungsvariablen:

- **Seriell (USB):** `MESHCORE_SERIAL_PORT`. `MESHCORE_SERIAL_BAUDRATE` ist standardmäßig 115200.
- **TCP:** `MESHCORE_TCP_HOST` und `MESHCORE_TCP_PORT` (Standard 5000).
- **BLE:** `MESHCORE_BLE_ADDRESS` und `MESHCORE_BLE_PIN` (die PIN ist bei BLE Pflicht: 1 bis 6 Ziffern).

Setzt du keine davon, sucht der Server selbst an den seriellen Schnittstellen nach einem Funkgerät. Setzt du mehr als eine Verbindungsart, startet der Server nicht.

Öffne die App unter `http://localhost:8000` (oder Adresse und Port, unter denen der Server läuft). Die obere Leiste zeigt, ob das Funkgerät verbunden ist.

Hinweise:

- Wenn du unter Windows eine MQTT-Integration nutzt, starte den Server mit `--loop none`, sonst schlagen MQTT-Verbindungen fehl.
- Web Push und der Kanalfinder brauchen HTTPS, wenn du nicht auf `localhost` arbeitest.
- Docker wird unterstützt, empfohlen ist aber der native Betrieb, weil in Containern Probleme mit seriellen Verbindungen gemeldet wurden.

### Beim ersten Start

Bei der ersten Verbindung übernimmt die App die Kontakte und Kanäle des Funkgeräts und beginnt, jedes empfangene Paket zu speichern. Nachrichten kommen sofort an. Kontakte erscheinen, sobald ihre Adverts empfangen werden, gib ihr in einem belebten Mesh also ein paar Minuten.

Gute erste Schritte:

1. Öffne **Einstellungen > Radio** und prüfe Name, Funkparameter und Standort.
2. Füge die Kanäle hinzu, die du nutzt (siehe Nachrichten).
3. Öffne **Knotenkarte** und **Mesh-Zustand**, sobald etwas Verkehr empfangen wurde.

### Funkgerät wechseln

Die App merkt sich jedes Funkgerät, das mit ihr verbunden war. Der Verlauf von Akku, Grundrauschen und Sendezeit wird pro Funkgerät gespeichert, damit zwei Funkgeräte nie in einem Diagramm vermischt werden. Kontakte, Kanäle, Pakete und Nachrichten teilen sich alle Funkgeräte.

Verbindet sich ein Funkgerät, das diese Installation noch nicht kennt, fragt ein Dialog **Ein anderes Funkgerät ist verbunden**. Wähle **Das ist ein neues Funkgerät**, oder **Es ersetzt ein früheres Funkgerät** und wähle das alte unter **Ersetzt**. Ein Ersatz kann den **Verlauf von Akku, Grundrauschen und Sendezeit**, die **Eigene Knoten** und die **Notiz** des früheren Funkgeräts übernehmen. Nichts wird verschoben oder gelöscht, und du kannst es später unter Einstellungen > Verbindung > Funkgeräte ändern oder rückgängig machen. **Später entscheiden** blendet den Dialog für diese Browsersitzung aus. Das Funkgerät funktioniert weiter, während du entscheidest.

Verlauf aus der Zeit vor der Funkgeräte-Erfassung wird automatisch dem verbundenen Funkgerät zugeordnet, wenn die App erkennt, dass er zu ihm gehört. Sonst fragt sie einmal, **Wem gehört dieser Verlauf?**: **Ja, er gehört zu diesem Funkgerät**, oder **Nein, getrennt halten**. Getrennter Verlauf bleibt auf Mein Knoten als **Vor der Funkgeräte-Erfassung** verfügbar.

### Mehrere Funkgeräte gleichzeitig

Läuft der Server im Multi-Radio-Modus, hat jedes Funkgerät einen eigenen Arbeitsbereich mit eigenen Kontakten, Nachrichten, Paketen und Einstellungen. Die Kanalliste ist gemeinsam: Ein Kanal, den du in einem Arbeitsbereich hinzufügst oder entfernst, wird in allen hinzugefügt oder entfernt. Der Name des Funkgeräts in der oberen Leiste öffnet eine Liste der anderen Funkgeräte; wähle eines aus, um zu wechseln. **Funkgeräte verwalten** öffnet die Seite, auf der du Funkgeräte hinzufügst, bearbeitest, startest, stoppst und entfernst und ihr Protokoll liest. Ein Funkgerät bekommt seinen Arbeitsbereich, sobald es einmal verbunden war. Eine Zahl neben dem Namen des Funkgeräts zeigt, wie viele ungelesene Nachrichten auf den anderen Funkgeräten warten; sie ist hervorgehoben, wenn eine Direktnachricht oder eine Erwähnung darunter ist. Der Ton für Erwähnungen und Direktnachrichten erklingt auch für ein anderes Funkgerät, wenn er in dessen Einstellungen eingeschaltet ist. Design, Sprache und Kartendarstellung gelten für alle Funkgeräte. Dieser Modus ist aus, solange der Betreiber des Servers ihn nicht einschaltet.

### Sprache und Design

Die Oberfläche gibt es auf Englisch, Niederländisch und Deutsch. Die Sprache wechselst du über das Sprachmenü in der oberen Leiste (Flagge und Sprachkürzel) oder unter **Einstellungen > Darstellung und Barrierefreiheit**. Die Wahl wird pro Browser gespeichert. Das Sonnen- oder Mondsymbol in der oberen Leiste öffnet die Designauswahl.

Zum Design **Windows 95** gehört ein **Desktop-Assistent**: Clippy erscheint, sobald du dieses Design wählst, bis du unter **Einstellungen > Darstellung und Barrierefreiheit** (unter der Designauswahl) oder im Designfenster über das Sonnen- oder Mondsymbol einen anderen Assistenten (Merlin, Bonzi, F1, Genie, Genius, Links, Peedy, Rocky, Rover oder einen von 26 weiteren, etwa Mother Nature, Courtney, Earl oder Santa) oder **Aus** wählst. Sobald du Windows 95 einmal benutzt hast, gibt es dieselbe Einstellung in jedem Design; andere Designs starten mit **Aus**, und ein dort gewählter Assistent erscheint in allen Designs. Der Assistent bleibt beim Navigieren sichtbar und informiert dich über neue Knoten, schwache Akkus (dein Funkgerät und Knoten mit Telemetrie aus den letzten 24 Stunden, unter dem eingestellten Schwellenwert; Knoten mit Netzstrom werden übersprungen), Direktnachrichten und @Erwähnungen, eine getrennte Funkverbindung und verfügbare Updates. Er meldet auch, wenn eine Direktnachricht von dir nicht bestätigt wurde (nur wenn dieser Chat nicht sichtbar ist), wenn eine Integration unter **Integrationen** eine Minute lang getrennt ist, und wenn ein per SNMP abgefragter Knoten nicht mehr antwortet. Beim ersten Öffnen einer Seite gibt er außerdem einen kurzen Tipp. Bevor er spricht, spielt er eine passende Animation ab (eine Warnung bei getrennter Funkverbindung, ein Jubel bei einem neuen Knoten), und wenn das, worum es geht, auf dem Bildschirm ist (die Zeile des Absenders in der Seitenleiste, der Funkstatus, die Akkuanzeige oder die Schaltfläche Einstellungen), zeigt er beim Sprechen darauf. Nicht jeder Assistent hat dieselben Animationen; einer ohne passende Animation spricht einfach. Klick auf die Sprechblase, um zu öffnen, worum es geht. Zieh den Assistenten, um ihn zu verschieben (die Stelle wird pro Browser gespeichert), doppelklick für einen Trick und rechtsklick, um ihn bis zum Neuladen der Seite wegzuschicken. Ein einfacher Klick auf den Assistenten öffnet ein kleines Menü: **Was habe ich verpasst?** zeigt die letzten 20 Zeilen, die er gesagt oder in einer stillen Phase zurückgehalten hat (klick auf eine Zeile, um zu öffnen, worum es ging), **Hilfe zu dieser Seite** öffnet dieses Handbuch beim Abschnitt zur aktuellen Seite, und der Rest schaltet ihn stumm, öffnet die Einstellungen zur Wahl eines anderen Assistenten oder blendet ihn bis zum Neuladen aus. Die Zusammenfassung nach einer stillen Phase öffnet dieselbe Liste, wenn du darauf klickst. Escape oder ein Klick an anderer Stelle schließt das Menü. Unter **Einstellungen > Darstellung und Barrierefreiheit** kannst du außerdem Arten von Meldungen unter **Informiere mich über** abschalten (Direktnachrichten und Erwähnungen, neue Knoten, Funkverbindung, schwache Akkus, beobachtete Knoten, Integrationen und SNMP, Updates, Seitentipps), den Assistenten für 15 Minuten, 1 Stunde oder bis zum Neuladen **Stummschalten** und tägliche **Ruhezeiten** festlegen. Solange er still ist, kommt nichts durch; danach fasst er in einer Zeile zusammen, was er zurückgehalten hat (Seitentipps werden nicht aufgehoben, sie kommen bei einem späteren Besuch wieder). Eine Akkuwarnung wird nach dem Neuladen nicht wiederholt. Mit einem CRT-Design nimmt der Assistent die Phosphorfarbe an und folgt den CRT-Bildschirmeffekten (Scanlinien, Phosphorglühen, Bildschirmkrümmung und Flackern). Die Bilder eines Assistenten werden erst heruntergeladen, wenn du ihn wählst, und er spielt keine Töne ab.

### Winter

Vom 1. Dezember bis zum 6. Januar schneit es in der App. Schnee fällt über die Seite, bleibt unten im Fenster liegen (auf dem Handy oben auf dem Nachrichtenfeld), und nach etwa einer Minute kommt ein Schneemann herein. Schalte es mit **Winterspaß** unter **Einstellungen > Darstellung und Barrierefreiheit > Winter** oder im Fenster hinter dem Sonnen- oder Mondsymbol ein oder aus. Den Rest des Jahres, und wenn dein System weniger Bewegung wünscht, ist es aus, bis du es einschaltest. Alles hier wird nur in diesem Browser gespeichert, und es wird nie etwas über Funk gesendet.

- **Schneefall**, **Liegender Schnee** und **Schneemann** lassen sich einzeln schalten. Regler bestimmen die Menge, wie schnell der Schnee anwächst, und wie oft der Schneemann spricht und jemand vorbeikommt. **Frost** ist zuerst aus; eingeschaltet überzieht Eis langsam das Fenster, solange viel Schnee liegt. Schieb den Schnee weg und es taut.
- Klicke auf die **Schaufel** im Schnee, um sie zu nehmen, und schieb den Schnee dann mit dem Zeiger oder dem Finger über den Rand.
- Klicke auf den Schneemann, um ihn umzuwerfen. Wische über dem Haufen hin und her, um ihn wieder aufzubauen, und zieh Hut, Nase, Schal und Arme dran. Unter **Schneemann bauen** setzt du jedes gefundene Teil an seinen Platz.
- Bring ihn einmal zu Fall und du gewinnst den **Schneeball**: Klicke oder tippe auf eine leere Stelle, um einen zu werfen. 50 Treffer auf Passanten gewinnen die **Schneefräse**. Sind **Passanten** an, fliegt ab und zu der Weihnachtsmann vorüber und lässt ein Geschenk mit einem neuen Teil fallen.
- **Winterspiel** zeigt die Aufgabe des Tages, deine Punkte, die **Node-Jagd** (triff in 60 Sekunden so viele laufende Nodes wie möglich; Escape beendet sie) und ein Album mit allen, die du getroffen und gehört hast.
- Die Schaltfläche **Winterwerkzeug** auf halber Höhe am rechten Rand wechselt zwischen Schaufel, Schneeball, Schneefräse und **Unbewaffnet** (Berühren ändert dann weder Schnee noch Schneemann). Sie verblasst nach ein paar Sekunden; geh mit dem Zeiger dorthin oder tippe dort, um sie zurückzuholen.
- Schaltflächen, Links, Chats, Formulare und die Karte funktionieren wie gewohnt, während es schneit.

### Geführte Tour

Neu in der App? Öffne das **Benutzerhandbuch** und klicke auf **Geführte Tour starten**. Ein Assistent zeigt dir dann in 12 Schritten die wichtigsten Teile: Er stellt sich neben den Teil, über den er spricht, und zeigt darauf, ein Rahmen markiert diesen Teil, und in einem kleinen Fenster neben dem Assistenten steht der Text mit **Zurück** und **Weiter**. Jeder Schritt öffnet die Seite, um die es geht. Die Tour navigiert nur: Sie schreibt oder sendet nie etwas.

- **Pausieren** hält die Tour an und merkt sich den Schritt. Mit **Tour fortsetzen** im Benutzerhandbuch oder im Menü, das sich beim Klick auf deinen Assistenten öffnet, geht es dort weiter. **Beenden** stoppt die Tour; du kannst sie jederzeit neu starten.
- Nichts wird blockiert. Du kannst die App weiter benutzen, während die Tour läuft, und den Assistenten zur Seite ziehen.
- Hast du keinen Assistenten eingeschaltet, kommt Clippy nur für die Tour dazu und geht wieder, sobald sie pausiert oder endet. Deine Assistenten-Einstellung ändert sich nicht. Mit einem eigenen Assistenten wird alles, was er während der Tour gesagt hätte, zurückgehalten und danach zusammengefasst.
- In einem Browser, der die App noch nie benutzt hat, bietet eine Leiste unten im Fenster die Tour einmal an: **Tour starten**, **Jetzt nicht** (beim nächsten Besuch fragt sie erneut) oder **Nicht mehr fragen**.
- Solange du keinen Kanal hast, entfallen die beiden Chat-Schritte.

Zwei kürzere Touren zeigen, was die Firmware deines Funkgeräts mitbringt. Ihre Schaltflächen erscheinen im Benutzerhandbuch und im Assistenten-Menü, sobald ein Funkgerät mit dieser Firmware verbunden war:

- **Tour MeshCore 1.18** (Companion-Firmware 1.18 oder neuer): die Befehlszeile unter **Einstellungen > Radio** und unter **Mein Knoten**, die Befehlszeile eines anderen Companions im Chat und in seinen Kontaktinfos, die **Remote-CLI**-Erlaubnis und das Sensor-Dashboard. Ein Schritt für einen Kontakt oder Sensor entfällt, wenn du keinen hast; die Tour öffnet den Companion, den du zuletzt gehört hast, nie den Meshcomod-Kontakt.
- **Tour meshcomod** (meshcomod-Firmware): der Bereich **Meshcomod (DMC-EV)**, der CAD-Knopf im Chat-Kopf, der eingebaute Kontakt **Meshcomod** (was du ihm schickst, läuft auf dem Funkgerät und geht nie über LoRa hinaus), die Befehlszeile und der **Companion-Empfangsfilter** mit Zählern und Sicherung. Schritte für Funktionen, die dein Build nicht hat, entfallen.
- Wenn ein Browser so ein Funkgerät zum ersten Mal sieht, bietet eine Karte diese Tour einmal an, auch wenn du die App schon benutzt hast. Es ist immer nur eine Karte zu sehen, und nach **Jetzt nicht** oder **Nicht mehr fragen** folgt bis zum nächsten Besuch keine weitere.

**Was ist neu** zeigt nach einem Update die sichtbaren Änderungen. Gibt es Änderungen, die dieser Browser noch nicht gezeigt hat, meldet eine Leiste unten **RTFM-EV wurde aktualisiert** mit ihrer Anzahl. Ein Update ohne sichtbare Änderungen zeigt keine Leiste.

- **Zeig es mir** führt dich an ihnen vorbei, **Jetzt nicht** fragt beim nächsten Besuch erneut, und **Dieses Update überspringen** lässt sie weg: Erst ein späteres Update fragt wieder.
- Eine Tour hat höchstens die 8 neuesten Änderungen. Der letzte Schritt sagt, wie viele es noch gibt; über den Link **Changelog-EV** unter **Einstellungen > Info und Links** findest du alle.
- Eine Änderung, die du noch nicht nutzen kannst (zum Beispiel ohne Repeater oder Apprise-Integration), entfällt und wird später angeboten, sobald es geht.
- Nach dem Pausieren geht es dort weiter, wo du warst. Kam inzwischen ein weiteres Update, kommen dessen Änderungen dazu.
- Die Schaltfläche **Was ist neu** im Benutzerhandbuch und im Assistenten-Menü zeigt die neuesten Änderungen jederzeit erneut.
- Schalte die Leiste mit **Nach einem Update eine Tour anbieten** aus, unter dem Theme bei **Einstellungen > Darstellung und Barrierefreiheit**. Sie kommt auch ohne Assistenten, aber nicht in einem Browser, der die App zum ersten Mal öffnet.

<!-- id: layout -->

## Der Aufbau

### Obere Leiste

Von links nach rechts zeigt die obere Leiste den App-Namen, den Verbindungsstatus als Punkt, ein Abzeichen **Wiederholt**, solange der Host-Repeater scharf ist, und den Akku des Funkgeräts, wenn du ihn in **Einstellungen > Darstellung und Barrierefreiheit** einschaltest. Auf breiten Bildschirmen siehst du außerdem ein kleines Diagramm der aktuellen Paketrate, den Verbindungsstatus als Text sowie den Funkgerätenamen mit dem kurzen öffentlichen Schlüssel (klicke auf den Schlüssel, um den vollständigen Schlüssel zu kopieren). Ist das Funkgerät getrennt oder pausiert, erscheint eine Schaltfläche **Erneut verbinden** oder **Verbinden**. Nach einer Aktualisierung des Servers kann eine Zeile unter der oberen Leiste melden, dass die Datenbank aktualisiert wird; warte, bis sie verschwindet, und starte den Server nicht neu. Danach folgen die Schaltfläche **Chatfenster** (öffnet das reine Chatfenster, siehe unten), die Schaltfläche **Einstellungen** (ein Punkt darauf bedeutet, dass eine neuere Version verfügbar ist), das Sprachmenü und die Design-Schaltfläche. Die Design-Schaltfläche öffnet ein Fenster mit einklappbaren Abschnitten für das Farbthema, die CRT-Bildschirmeffekte, **Barrierefreiheit** (Farbenblind-Modus und Leseschrift) und den Desktop-Assistenten; die Abschnitte, die du aufklappst, bleiben beim nächsten Mal offen.

Auf schmalen Bildschirmen öffnet eine Menü-Schaltfläche ganz links die Seitenleiste. In einer Unterhaltung öffnet die Schaltfläche **Chat wechseln** (zwei Pfeile, links vom Namen) eine kurze Liste deiner Favoriten und letzten Unterhaltungen; ein Punkt darauf bedeutet, dass eine andere Unterhaltung ungelesene Nachrichten hat. Tippe eine an, um sie zu öffnen, oder **Alle Chats** für die vollständige Seitenleiste.

Auf dem Telefon bleiben in der Chat-Kopfzeile nur die Benachrichtigungsglocke und der Favoritenstern neben dem Namen. Alle anderen Schaltflächen (etwa Pfaderkennung, Direct Trace, Standort teilen und Löschen) stehen im Menü **Weitere Aktionen** (drei Punkte). Im Hochformat zeigt eine Nachricht die Schaltfläche **Antworten**; tippe die Nachricht an, um die anderen Aktionen zu sehen. Auf den Werkzeugseiten steht vor dem Titel eine Schaltfläche zum Wechseln des Chats.

### Seitenleiste

Die Seitenleiste ist die Hauptnavigation. Ihre Abschnitte in der Standardreihenfolge:

- **Favoriten:** favorisierte Kanäle und Kontakte, aufgeteilt in Favorisierte Kanäle, Favorisierte Companions, Favorisierte Repeater, Favorisierte Room-Server und Favorisierte Sensoren.
- **Eigene Nodes:** Kontakte, deren Besitzer dein eigenes Funkgerät ist, oder ein Funkgerät, das es ersetzt hat, wenn diese Verknüpfung **Eigene Knoten** übernimmt. Nur sichtbar, wenn es mindestens einen gibt.
- **Kanäle:** deine Kanäle. Ein Symbol neben der Überschrift öffnet Import und Export von Kanälen.
- **Kontakte:** alle Kontakte, mit Filterschaltern für Alle, Companions, Sensoren, Repeater und Raumserver.
- Die **Kontaktgruppen**, die du selbst anlegst.
- **Werkzeuge:** die Analyse- und Hilfsansichten (siehe Werkzeuge). Der Abschnitt ist zuerst eingeklappt; klicke auf die Überschrift, um ihn zu öffnen.

Jeder Abschnitt lässt sich ein- und ausklappen. Sortierschaltflächen in den Überschriften wechseln zwischen letzter Aktivität und alphabetischer Reihenfolge. Zahlen ungelesener Nachrichten und Erwähnungen stehen an den Zeilen, und **Alle als gelesen markieren** setzt alle zurück. Das Suchfeld filtert Kanäle und Kontakte nach Namen.

Die Schaltfläche oben links in der Seitenleiste (oder die Taste `[`, wenn du nicht in einem Feld tippst) klappt sie zu einer schmalen Leiste ein und wieder aus. Die schmale Leiste zeigt ein Symbol pro Werkzeuggruppe (Chat-Werkzeuge, Karte, Überwachung und so weiter, in deiner eigenen Reihenfolge). Klicke auf ein Symbol, um daneben ein Menü mit den Werkzeugen dieser Gruppe zu öffnen; mit der Tastatur öffnen es Enter, Leertaste oder Pfeil rechts, mit Pfeil auf und ab bewegst du dich darin, und Escape oder Pfeil links schließt es. Die Gruppe mit der geöffneten Seite ist markiert, im Menü auch das geöffnete Werkzeug. Ein Punkt an der Bibliothek bedeutet, dass der Kanalfinder läuft. Eine Gruppe mit nur einem sichtbaren Werkzeug zeigt dieses Werkzeug und öffnet es direkt. Wenn du lieber ein Symbol pro Werkzeug möchtest, wähle **Jedes Werkzeug** unter Einstellungen > Darstellung und Barrierefreiheit > **Eingeklappte Seitenleiste**; die Wahl wird in diesem Browser gespeichert.

Wenn die Chats in der Seitenleiste stehen (**Chatliste** auf **In der Seitenleiste** oder ein Bildschirm unter 1100 Pixel Breite), zeigt die Leiste unter den Werkzeugen deine Favoriten und dann deine letzten Unterhaltungen als kleine Avatare mit der Zahl ungelesener Nachrichten (rot bei einer Direktnachricht oder Erwähnung). Zeige auf einen Avatar oder gehe mit Tab dorthin, um den Namen zu sehen; ein Klick öffnet die Unterhaltung. Die Leiste folgt deinen Seitenleisten-Einstellungen: ausgeblendete Abschnitte und Favoritengruppen bleiben ausgeblendet, und blockierte Kontakte und stummgeschaltete Kanäle fehlen in der Liste der letzten Unterhaltungen. Bei Tablet-Breite (768 bis 1099 Pixel) beginnt die Seitenleiste als schmale Leiste; sobald du sie selbst ein- oder ausklappst, bleibt diese Wahl auf jeder Breite bestehen, bis **Auf Standard zurücksetzen**.

**Kanal/Kontakt hinzufügen** oben öffnet das Fenster Neue Unterhaltung.

### Chatliste

Auf einem Bildschirm ab 1100 Pixel Breite haben deine Chats eine eigene Spalte zwischen der Seitenleiste und der Unterhaltung, und die Seitenleiste enthält nur noch die Navigation: **Kanal/Kontakt hinzufügen**, die Gruppen der Werkzeuge und die Einstellungen. Wo die Chats stehen, wählst du unter Einstellungen > Darstellung und Barrierefreiheit > **Chatliste**: **Eigene Spalte** (auf jeder Seite außer den Einstellungen), **Eigene Spalte, nur bei Chats** (damit beginnt ein neuer Browser) oder **In der Seitenleiste** (die Abschnitte oben). Mit **nur bei Chats** ist die Spalte sichtbar, solange ein Kanal, ein Chat mit einem Kontakt oder die Infoseite eines Kontakts offen ist, und andere Seiten wie die Karte oder Mesh Health bekommen die volle Breite. Oben in der Seitenleiste (und in der schmalen Leiste) steht dann **Chats** mit der Zahl deiner ungelesenen Nachrichten (in der schmalen Leiste ein Punkt), rot bei einer Direktnachricht oder Erwähnung, und bringt dich zum zuletzt geöffneten Chat zurück, oder zum ersten der Liste. Suche, Filter, Scrollposition und der eingeklappte Zustand der Spalte bleiben erhalten, solange sie ausgeblendet ist. Die Wahl wird in diesem Browser gespeichert. Auf schmaleren Bildschirmen und Handys stehen die Chats immer in der Seitenleiste, der schmalen Leiste und dem Menü.

Die Spalte zeigt jeden Kanal und Kontakt, die neueste Nachricht zuerst, mit deinen Favoriten oben. Jede Zeile zeigt den Avatar des Kontakts oder eine farbige Kachel mit den Anfangsbuchstaben des Kanals, den Namen (deinen eigenen Namen für einen Kontakt, wenn du einen vergeben hast), die Zeit der letzten Nachricht und diese Nachricht in einer Zeile als "Absender: Text" (**Du:** für deine eigene). Ungelesene Nachrichten erscheinen als Zahl, rot bei einer Direktnachricht oder einer Erwähnung. Ein stummgeschalteter Kanal zeigt eine durchgestrichene Glocke.

- Die Schaltflächen **Alle**, **Kanäle**, **Kontakte** und **Favoriten**, dazu eine pro Kontaktgruppe, filtern die Liste. Das Suchfeld filtert nach Name, eigenem Namen oder dem Anfang des Schlüssels.
- Die Sortierschaltfläche wechselt zwischen **Letzte Aktivität** und **Name**.
- **Alle als gelesen markieren** (das doppelte Häkchen) löscht alle Zähler für ungelesene Nachrichten.
- Mit den Pfeiltasten bewegst du dich durch die Liste, Pos1 und Ende springen an Anfang und Ende, und Enter öffnet den Chat. Aus dem Suchfeld bringt dich die Pfeiltaste nach unten in die Liste.
- Die Einklappschaltfläche macht aus der Spalte einen schmalen Streifen mit Avataren und einem Punkt bei ungelesenen Chats; zeige auf einen, um den Namen zu sehen. Die Spalte merkt sich, ob sie eingeklappt war.

In der Spaltenansicht lässt **Seitenleiste anpassen** die Abschnittsreihenfolge und die Favoriten-Reihenfolge weg, weil diese nur die Chat-Abschnitte der Seitenleiste ordnen. Kontaktgruppen funktionieren dort weiterhin und erscheinen in der Spalte als Filter.

### Seitenleiste anpassen

Mit der Schaltfläche **Seitenleiste anpassen** (neben Kanal/Kontakt hinzufügen) kannst du:

- Abschnitte, Werkzeuge und Favoritengruppen umsortieren (Abschnittsreihenfolge, Werkzeugreihenfolge, Favoriten-Reihenfolge). Unter Werkzeugreihenfolge verschieben die Schaltflächen nach oben und nach unten an einer Gruppenüberschrift die ganze Gruppe (Karte, Überwachung, Paket-Tools und so weiter); Werkzeuge verschiebst du innerhalb ihrer Gruppe.
- Einen Abschnitt oder ein Werkzeug ausblenden (**Aus Seitenleiste ausblenden** / **In Seitenleiste anzeigen**).
- **Kontaktgruppen** anlegen. Eine Gruppe wird ein eigener Abschnitt der Seitenleiste. Einträge fügst du im Infobereich eines Kontakts oder Kanals zu Gruppen hinzu, und ein Eintrag kann in mehreren Gruppen stehen. Beim Löschen einer Gruppe bleiben ihre Kontakte und Kanäle erhalten.
- **Auf Standard zurücksetzen**.

### Befehlspalette

Drücke Strg+K (Cmd+K unter macOS), um die Befehlspalette zu öffnen, und springe durch Tippen zu Unterhaltungen, Einstellungen und Werkzeugen. Drücke `[`, um die Seitenleiste ein- oder auszuklappen (auf deutschen Tastaturen AltGr+8). Drücke `?` (oder nutze **Tastenkürzel** oben in dieser Anleitung) für die Liste aller Tastenkürzel.

### Erklärungen auf Touchscreens

Viele Badges, Symbole und gekürzte Werte haben eine Erklärung, die eine Maus beim Darüberfahren zeigt. Tippe auf einem Touchscreen auf ein solches Element, um die Erklärung in einer kleinen Sprechblase zu sehen. Tippe erneut darauf, tippe woandershin oder scrolle, um sie zu schließen. Schaltflächen und Links sind nicht betroffen: Ein Tippen darauf tut, wofür sie da sind.

### Unterhaltungsbereich

Die große Fläche rechts zeigt, was du ausgewählt hast: einen Chat, eine Kontaktseite, ein Repeater-Dashboard oder ein Werkzeug. Die Adresse im Browser folgt der Ansicht (zum Beispiel `#map` oder `#settings/radio`), sodass du Ansichten als Lesezeichen speichern kannst. Mit **Letzte Unterhaltung erneut öffnen** (Einstellungen > Nachrichten und Chat) öffnet die reine Adresse deinen letzten Chat wieder.

### Chatfenster

Die Schaltfläche **Chatfenster** in der oberen Leiste öffnet ein eigenes, leichteres Fenster nur für Nachrichten, aufgebaut wie ein klassischer IRC-Client: Unterhaltungen links, der Chat in der Mitte und die letzten Absender dieses Chats rechts. Es läuft eigenständig, du kannst also den Haupt-Tab schließen und nur dieses Fenster offen lassen. Es lädt weder die Karte noch den Paket-Feed oder die anderen Werkzeuge und bittet den Server, den Rohpaket-Datenstrom wegzulassen.

Alles in einem Chat funktioniert wie in der Haupt-App: die Schaltflächen im Chatkopf, Nachrichtenaktionen, das Eingabefeld, die Raum-Anmeldung, Kontakt- und Kanalinfo, **Neu** (eine Unterhaltung beginnen oder einen Kanal hinzufügen) und **Suchen**. Alles, was kein Chat ist (die Karte, das Kanalregister, ein Repeater-Dashboard, die Einstellungen), öffnet sich in der Haupt-App.

Die Werkzeugleiste bietet zusätzlich:

- **Zeilen / Blasen:** klassische Zeilen (`[Zeit] <Name> Text`) oder die gewohnten Nachrichtenblasen. In der Zeilenansicht erwähnt ein Klick auf einen Namen diesen Absender, der kleine Punkt davor öffnet seine Kontaktinfo.
- **Skin:** **mIRC**, **mIRC dunkel** oder **App-Design**, um dem Design der Haupt-App zu folgen.
- **Abdocken:** öffnet den aktuellen Chat in einem eigenen kleinen Fenster.
- **Haupt-App:** öffnet die vollständige App mit derselben Unterhaltung.

Skin und Ansicht werden pro Browser gespeichert. Solange ein Haupt-Tab offen ist, überlässt das Chatfenster ihm den Erwähnungston und die Browser-Benachrichtigungen, damit nichts doppelt ertönt. Die Liste rechts zeigt, wer in den geladenen Nachrichten geschrieben hat; MeshCore-Kanäle haben keine Mitgliederliste.

<!-- id: messaging -->

## Nachrichten

### Eine Unterhaltung beginnen

Klicke auf **Kanal/Kontakt hinzufügen**. Das Fenster hat diese Reiter:

- **Kontakt:** gib einen Namen, den öffentlichen Schlüssel aus 64 Hexadezimalzeichen und einen Typ ein. Damit der Schlüssel für dich eingetragen wird, füge unter **Analyzer-Link oder öffentlichen Schlüssel einfügen** einen Node-Link einer deiner Analyzer-Seiten (Einstellungen > Daten und Speicher > Externe Analyzer), einen reinen öffentlichen Schlüssel oder einen `#add-contact`-Link (siehe unten) ein. Ein unbekannter Link ergibt eine Meldung statt einer Vermutung. Das Einfügen füllt nur das Formular aus: Der Kontakt wird hinzugefügt, wenn du auf **Erstellen** klickst.
  **Standort (optional):** Breiten- und Längengrad eintippen, ein `lat, lon`-Paar in eines der Felder einfügen oder **Auf Karte auswählen...** nutzen. Beide oder keines angeben; `0, 0` zählt als keines. Er wird als manueller Standort des Kontakts gespeichert (derselbe, den du in der Kontaktinfo ändern kannst) und daher nur verwendet, solange der Node keine eigene Position sendet (oder immer, siehe **Einstellungen > Karte und Standort > Manuelle Standorte**). Wird ein vorhandener Kontakt mit leeren Feldern erneut hinzugefügt, bleibt sein Standort erhalten. Es wird nichts gesendet.
- **Add-Contact-Link:** Wenn du `#add-contact?pubkey=<64 hex>&name=<Name>` auf deiner RTFM-EV-Adresse öffnest, öffnet sich dieser Reiter mit Schlüssel und Namen ausgefüllt. Der Link fügt den Kontakt nie selbst hinzu und wird aus der Adresszeile entfernt, damit ein Neuladen das Formular nicht erneut öffnet. Der Name ist reiner Text, höchstens 32 Zeichen. Die Typliste hat Client, Repeater und Room Server; einen Sensor kannst du so nicht hinzufügen.
- **Kontaktlink:** füge einen `meshcore://`-Link aus einem anderen MeshCore-Client ein. Die Signatur des Adverts wird geprüft, bevor der Kontakt übernommen wird. Es wird nichts gesendet.
- **Privater Kanal:** gib einen Namen und einen Schlüssel aus 32 Hexadezimalzeichen ein, oder erzeuge einen zufälligen Schlüssel.
- **Hashtag-Kanal:** tritt einem öffentlichen Hashtag-Kanal bei. Der Schlüssel wird aus dem Kanalnamen abgeleitet, daher landet jeder, der denselben Namen eingibt, im selben Kanal.
- **Kanäle in Masse hinzufügen:** füge mehrere Hashtag-Kanalnamen ein (einen pro Zeile, oder durch Leerzeichen oder Kommas getrennt). Dieser Reiter erscheint nur, wenn du beim Klick auf Kanal/Kontakt hinzufügen die Alt-Taste (Option unter macOS) gedrückt hältst.

Kanalnamen dürfen einschließlich `#` höchstens 32 Bytes lang sein. Standardmäßig werden Namen auf Kleinbuchstaben, Ziffern und Bindestriche vereinheitlicht. Schalte **Großbuchstaben, Leerzeichen und erweiterte Zeichen zulassen** ein, um den Namen genau wie eingegeben zu hashen, so wie andere MeshCore-Clients. Gibt es gespeicherte Pakete, die noch nicht entschlüsselt werden konnten, bietet das Fenster an, den neuen Schlüssel darauf anzuwenden.

### Communities sowie Import und Export

Das Symbol neben der Überschrift Kanäle öffnet **Kanäle importieren / exportieren**. Der Export speichert deine Kanäle als Textdatei, einen pro Zeile, und der Import liest eine solche Datei ein. Im Reiter **Communities** trittst du einer meshcore-open-Community bei, indem du ihren Code einfügst oder ihren QR-Code scannst (Kamera oder Bild). Community-Kanäle nutzen Schlüssel, die aus dem gemeinsamen Geheimnis abgeleitet werden, und funktionieren daher mit meshcore-open. Das Scannen mit der Kamera braucht HTTPS oder `localhost`.

### Lesen und Senden

- Tippe in das Nachrichtenfeld und sende. Bis 30 Sekunden nach dem Senden einer Kanalnachricht kannst du sie erneut senden. Direktnachrichten, die nach allen Versuchen keine Bestätigung erhalten, zeigen **Fehlgeschlagen**.
- Die **Emoji-Auswahl** bietet Suche, zuletzt genutzte Emoji und Hauttöne. Sie zeigt, wie viele Bytes jedes Emoji kostet, denn Nachrichten sind in der Größe begrenzt.
- Nachrichten, die das Funkgerät wahrscheinlich abschneiden würde oder die mehrere Repeater eventuell nicht überstehen, werden unter dem Eingabefeld markiert.
- Nachrichten zeigen die Anzahl der Hops und mit **Pfad-Hop-Breite anzeigen** die Breite jeder Hop-ID. Klicke auf den Pfad einer Nachricht, um ihre Route und empfangene Echos zu sehen.
- SMAZ-komprimierte Nachrichten anderer Clients werden entschlüsselt angezeigt. Bilder, die über meshcore-open gesendet wurden, erscheinen als Platzhalter "Bild (nicht unterstützt)".
- **Komprimiert senden (SMAZ)**, das Verkleinern-Symbol in der Chat-Kopfzeile (auf dem Telefon im Menü **Weitere Aktionen**), komprimiert den Text, den du in diesem Chat sendest, damit eine längere Nachricht in ein Paket passt. Es ist standardmäßig aus und wird pro Chat in diesem Browser gemerkt. **Nur Apps, die SMAZ lesen, etwa MeshCore Open und RTFM-EV, zeigen diese Nachrichten an. Alle anderen sehen unlesbaren Text, der mit `s:` beginnt**, also nutze es nur, wenn du weißt, was die anderen verwenden. Solange es an ist, zählt der Zähler unter dem Nachrichtenfeld die Bytes, die über Funk gehen, und nennt die Größe ohne Komprimierung. Eine Nachricht, die nicht kleiner würde, geht als normaler Text hinaus, und die Zeile unter dem Feld sagt das. Bilder, GIFs, Standorte, Reaktionen, Notfallnachrichten und andere Nachrichten mit eigenem Format werden nie komprimiert, ebenso nichts, was an einen Repeater oder Sensor geht. Eine Kanalnachricht bleibt auch dann normaler Text, wenn dein Funkgerätename `:`, `[` oder `]` enthält, weil Empfänger den komprimierten Teil dann nicht finden. Dein Chat, die Suche und Antworten behalten den lesbaren Text, und erneutes Senden schickt dieselben Bytes noch einmal.
- **Geteilte Nachrichten**: Manche Absender teilen einen langen Text in nummerierte Teile, etwa `(1/3) ...` (meshmonitor), `[1/3] ...` (mesh-client) oder `... (1/3)` (meshcore-bot). RTFM-EV zeigt eine solche Reihe als eine Nachricht: der Text der Teile in Reihenfolge zusammengefügt, ohne die Nummern. Teile gehören zusammen, wenn sie vom selben Absender im selben Chat kommen, dieselbe Gesamtzahl haben und innerhalb von 10 Minuten eintreffen; ein einzelner Teil allein oder eine Zahl an anderer Stelle im Text bleibt unverändert. Das Label neben der Uhrzeit zeigt **3 Teile**, oder **2 von 3 empfangen**, wenn ein Teil fehlt (im Text als `…` gezeigt). Ein Klick darauf zeigt jeden Originalteil mit eigener Uhrzeit, Hops und Aktionen (Antworten, Reagieren, Lesezeichen, Löschen). Eine wiederholte Kopie eines Teils steht als **Doppelt** dabei und wird nicht zweimal eingefügt. Das ändert nur die Anzeige; die gespeicherten Nachrichten bleiben wie empfangen. Abschalten mit **Geteilte Nachrichten gruppieren** unter Einstellungen > Nachrichten und Chat. Ein einfaches `1/3` am Ende einer Nachricht wird standardmäßig nicht genutzt, weil auch andere Nachrichten wie Batteriewarnungen so enden; **Auch ein einfaches "1/3" am Ende gruppieren** nimmt es mit auf.
- **Chat-Formatierung** anderer Apps wie MeshCore Open wird formatiert angezeigt: `**fett**`, `__kursiv__`, `_unterstrichen_`, `~~durchgestrichen~~`, Text zwischen drei Backticks in Monospace und Farbtags wie `[r]rot[/r]` (Schlüssel lb, bk, gr, r, g, b, y, o, p, w; die Farben folgen deinem Theme und dem Farbenblind-Modus). Wörter wie `snake_case` bleiben wie getippt. Eine Zitat-Antwort (`@[Name] >Anfang ihrer Nachricht` in der ersten Zeile) zeigt die zitierte Nachricht über der Antwort: ein Klick springt dorthin. Ist diese Nachricht nicht geladen, steht der zitierte Anfang mit einem Hinweis da. Suche, Lesezeichen, Benachrichtigungen und Push zeigen den Text ohne Zeichen. Schalte **Chat-Formatierung anzeigen** unter Einstellungen > Nachrichten und Chat aus, um Nachrichten genau wie empfangen zu sehen. Eine Antwort aus MCO Advanced (MCMP) nennt genau die Nachricht, auf die sie antwortet: Dieses Zitat erscheint auch, wenn die Nachricht nicht geladen ist, und meldet, dass sie nicht gefunden wurde, sobald sie gelöscht oder abgelaufen ist. RTFM-EV fügt dem, was du sendest, keine Formatierung hinzu. **Antworten** setzt `@[Name] >erste 10 Zeichen...` ins Nachrichtenfeld, damit MeshCore Open und RTFM-EV zeigen, auf welche Nachricht du antwortest; in einem Room nennt es den Verfasser des Beitrags. Das Zitat wird mit deiner Antwort gesendet und zählt im Bytezähler mit. Schalte **Beim Antworten die Nachricht zitieren** unter Einstellungen > Nachrichten und Chat aus, um nur `@[Name]` zu senden.
- **Verifizierte Absender**: MCO Advanced (MCMP v3) kann eine Kanalnachricht mit dem Schlüssel des Absender-Knotens signieren. RTFM-EV prüft diese Signatur beim Eingang, mit den vollständigen Schlüsseln bekannter Kontakte mit genau diesem Namen. Ein grünes Schild bedeutet, dass einer dieser Schlüssel signiert hat; fahre mit der Maus darüber für den Fingerabdruck des Schlüssels. Eine Signatur belegt, welcher Schlüssel signiert hat, nicht wer einen Namen trägt: Zwei Knoten können denselben Namen nutzen. Ein graues Schild mit Fragezeichen bedeutet, dass die Nachricht signiert ist, aber nicht bestätigt werden konnte: Noch kein bekannter Kontakt mit diesem Namen hat einen vollständigen Schlüssel, oder die Signatur passte nicht (ein umbenannter Knoten oder eine geänderte Nachricht kann die Ursache sein). Unsignierte Nachrichten zeigen nichts. Die Prüfung erfolgt einmal, beim Eingang; RTFM-EV signiert nie, was du sendest.
- Scope-Abzeichen zeigen, ob eine Kanalnachricht Direkt (0 Hops), Ohne Region (einfacher Flood) oder mit Regions-Scope empfangen wurde.

### Aktionen an einer Nachricht

Fahre mit der Maus über eine Nachricht für **Reagieren**, **Antworten** (nicht bei eigenen Nachrichten), **Ab hier als ungelesen markieren** (auf dem Server gespeichert, daher in jedem Browser sichtbar), **Löschen** und **Erneut versuchen** bei fehlgeschlagenen Direktnachrichten.

- Reaktionen und Antworten nutzen das Klartextformat, das andere MeshCore-Clients verstehen. Eine empfangene Reaktion zeigt, zu welcher Nachricht sie gehört.
- **Löschen** entfernt die Nachricht nur aus deinem lokalen Verlauf. Es wird nichts gesendet, und andere Clients behalten ihre Kopie.
- **Teilen, wie diese Nachricht gereist ist** (bei Nachrichten mit einem Pfad, und als **Teilen** in der Pfadansicht) erstellt ein Bild der Wege, auf denen die Nachricht dein Funkgerät erreichte: eine Karte mit Absender, Hops und deinem Funkgerät, den Nachrichtentext und bis zu vier Zahlen (Routen, Hops, Luftlinie, bestes SNR an deinem Funkgerät). Danach folgt eine Animation (GIF), die die Routen Hop für Hop zeichnet. **Teilen** öffnet das Teilen-Menü deines Geräts, **Bild kopieren** kopiert das Bild; beides braucht HTTPS oder localhost. **Bild herunterladen** und **Animation herunterladen** funktionieren immer. **Meine Position verbergen** zeichnet die Routen als Schema statt auf einer Karte, ohne Knotennamen oder echte Richtungen, und wird in diesem Browser gespeichert; Titel, Text und Zahlen (auch die Luftlinie) bleiben auf dem Bild. Über das Funkgerät wird nichts gesendet.
- Dieselbe Art Bild steckt hinter **Teilen** bei einem Trace-Ergebnis (jeder Hop mit dem dort gehörten SNR, der Weg hin und zurück), beim **Radar direkt gehört** in Mein Knoten (die Knoten, die dein Funkgerät direkt hört), im Kopf von Mesh Health auf Tabs mit Zeitfenster (die gehörten Knoten und die Pakete pro Stunde), in den Filterbereichen einer SNMP-Knotenseite, im Verlauf des Empfangsfilters des Companion, als **Als Bild teilen** im Tab Spam & Bots (mit **Häufigste Quellen zeigen**, standardmäßig aus) und neben den Gesamtwerten des Host-Repeaters (nur ein Bild). **Meine Position verbergen** gibt es bei den Bildern von Nachrichten, Traces und dem Radar.

### Übersetzen

**Übersetzen** (das Sprachsymbol bei den Aktionen einer Nachricht) lässt ein Sprachmodell die Nachricht in die Sprache übersetzen, auf die die App eingestellt ist. Es ist nur da, wenn Modellanbieter und Modell unter **Einstellungen > Nachrichten und Chat** eingetragen und eingeschaltet sind (dieselben, die die Zusammenfassungen ungelesener Nachrichten schreiben), und nicht bei Bildern oder Reaktionen.

- Eine Nachricht pro Klick, nur wenn du darum bittest. Die Übersetzung steht unter dem Original mit **Maschinelle Übersetzung durch** und dem Namen des Modells; sie kann falsch sein, prüfe also, was wichtig ist. **Übersetzung ausblenden** (dasselbe Symbol oder das Kreuz) klappt sie wieder ein.
- Findet das Modell die Nachricht bereits in deiner Sprache, steht dort **Bereits in deiner Sprache**.
- Jede Antwort wird auf dem Server pro Nachricht, Sprache und Modell gespeichert, erneutes Übersetzen geht also sofort. Ein anderes Modell ergibt eine neue Übersetzung. Das Löschen der Nachricht oder die Aufbewahrungsfrist entfernt sie mit.
- Der Text der Nachricht, die du übersetzt, geht an den eingestellten Modellanbieter. Standardmäßig ist das ein eigener Ollama-Server; bei einem gehosteten Anbieter verlässt der Text diesen Computer und kann Geld kosten. Über Funk geht nichts, und was du selbst sendest, wird nicht übersetzt.
- **Der Ollama-Server ist nicht erreichbar** heißt, dass Server oder Modell nicht geantwortet haben; prüfe Adresse und Modell in den Einstellungen und wähle **Erneut versuchen**. Bei einem anderen Anbieter nennt die Meldung den Grund, etwa einen abgelehnten Schlüssel oder fehlendes Guthaben.

### Erwähnungen

Erwähnt jemand deinen Namen in einem Kanal, den du gerade nicht offen hast, erscheint das im Erwähnungsticker (einschalten mit **Erwähnungsticker anzeigen** in Einstellungen > Radio). Klicke auf einen Eintrag, um zur Nachricht zu springen. In Nachrichten genannte Hashtag-Kanäle können mit **Erwaehnte Kanaele automatisch zum Register hinzufuegen** automatisch ins Kanalregister übernommen werden.

### MeshDeck

Tools > **MeshDeck** zeigt Spalten nebeneinander, die jeweils einer Sache folgen, die du auswählst: einem Kanal, einer DM oder einem Room oder einem Wort oder Satz. Nutze **Spalte hinzufügen** und wähle den Typ. Eine Stichwortspalte durchsucht jede Unterhaltung (**Das ganze Mesh**) oder einen Kanal deiner Wahl, ohne auf Groß- und Kleinschreibung zu achten; wie die Nachrichtensuche findet sie auch den Namen eines Absenders im Kanal.

- Neue Nachrichten erscheinen oben in jeder Spalte, sobald sie ankommen. Wenn du in einer Spalte nach unten gescrollt hast, warten sie hinter einer **N neu**-Schaltfläche; klicke darauf, um wieder nach oben zu springen. Bricht die Verbindung zum Server ab und kommt zurück, holt jede Spalte die verpassten Nachrichten nach.
- Jede Karte zeigt den Absender, die Nachricht mit Links und Abzeichen (Notruf, Signatur) sowie die Hop-Anzahl, wie oft sie gehört wurde und die Uhrzeit. In einer Stichwortspalte über das ganze Mesh nennt die Karte auch die Unterhaltung. Klicke auf eine Karte, um die Nachricht im Chat zu öffnen.
- Die Filterschaltfläche einer Spalte zeigt nur Absender, deren Name einen Text enthält, und blendet Spam, Duplikate, fehlerhafte Nachrichten, Treffer des Namensmusters, Bots oder Kanalnachrichten ohne Region aus. Eine neue Spalte startet mit den Ausblendfiltern, die du im Chat nutzt.
- Verschiebe eine Spalte, indem du ihren Kopf ziehst, oder mit **Nach links** und **Nach rechts** im **...**-Menü, wo auch **Spalte entfernen** steht. **Spalten sortieren** (die Pfeile neben **Spalte hinzufügen**) ordnet sie nach Name, nach Typ oder nach neuester Nachricht.
- Dasselbe **...**-Menü legt die Reihenfolge der Karten fest: **Neueste zuerst**, **Älteste zuerst** (neue Nachrichten kommen unten an), **Am häufigsten gehört zuerst** oder **Wenigste Hops zuerst** (neue Nachrichten kommen sofort an ihren Platz).
- Die Spalten werden auf dem Server gespeichert, daher sind sie in jedem Browser und auf jedem Gerät gleich.
- Auf einem Telefon zeigt MeshDeck eine Spalte nach der anderen; wähle sie oben in der Auswahl.

MeshDeck liest nur: es gibt kein Nachrichtenfeld und es wird nichts über das Funkgerät gesendet.

### Dashboards

Werkzeuge > **Dashboards** enthält Seiten, die du selbst aus Karten baust. Jedes Dashboard, das du erstellst, steht unter **Dashboards** in der Seitenleiste. Dashboards werden auf dem Server gespeichert, daher sehen alle, die diese Installation öffnen, dieselben.

- **Neues Dashboard** fragt nach einem Namen (eingeben und Enter drücken, oder **Erstellen**) und öffnet das leere Dashboard. **Reihenfolge ändern** legt die Reihenfolge der Liste und der Zeilen in der Seitenleiste fest.
- Drücke auf einem Dashboard auf **Bearbeiten**. **Karte hinzufügen** öffnet den Katalog, nach Art gruppiert; eine neue Karte kommt nach unten. Ziehe eine Karte an der Titelleiste und ändere die Größe an der Ecke rechts unten. **Fertig** speichert, **Abbrechen** verwirft die Änderungen.
- Jede Karte hat im Bearbeitungsmodus auch Knöpfe, damit Tastatur und Touchscreen dasselbe können: **nach oben**, **nach unten**, **nach links**, **nach rechts**, **breiter**, **schmaler**, **höher**, **niedriger**, Einstellungen (wenn die Karte welche hat) und **entfernen**.
- Die Karten: **Notiz** (eigener Text; schreibe ihn in den Karteneinstellungen), **Akku (eigenes Funkgerät)** (die letzte Akkuspannung des verbundenen Funkgeräts) und unter **Mein Knoten** jeder Abschnitt und jedes Diagramm der Seite Mein Knoten als eigene Karte. Die App-Karten und die Entitätskarten stehen weiter unten.
- Eine Diagrammkarte von Mein Knoten folgt dem Zeitraum des Dashboards oder einem eigenen: Öffne im Bearbeitungsmodus ihre Einstellungen und wähle **Eigener Zeitraum**. Die Karte zeigt diesen Zeitraum dann neben dem Titel.
- Karten ohne Inhalt (zum Beispiel **Empfangsfehler** bei einem Funkgerät, das sie nicht zählt) werden außerhalb des Bearbeitungsmodus ausgelassen, und die Karten daneben rücken nach. Im Bearbeitungsmodus zeigen sie "Noch keine Daten", damit du sie trotzdem platzieren kannst.
- Gibt es mehr als ein Funkgerät, wählt eine Auswahl **Funkgerät** neben dem Zeitraum, von welchem Funkgerät die Karten Akku, Grundrauschen und Sendezeit zeigen (siehe Mein Knoten). Die Aktualisieren-Taste lädt die Daten aller Karten neu.
- **Entitätskarten** (**Wert**, **Anzeige**, **Diagramm**, **Status**) zeigen einen Messwert eines Knotens oder deines eigenen Funkgeräts. Wähle in den Karteneinstellungen den Knoten (Suche nach Name oder Anfang des Schlüssels, oder **Eigenes Funkgerät**), dann den **Messwert** und optional eine **Beschriftung**. Die Liste der Messwerte enthält, was für diesen Knoten gespeichert ist: LPP-Sensoren aus der Kontakttelemetrie (pro Kanal), Repeater-Telemetrie (Akku, Grundrauschen, Paketzähler und mehr; nur Repeater), SNMP-Werte, **Zuletzt gehört**, **Node-watch-Meldungen** und für Repeater und Raumserver SNR und RSSI der Pakete, die sie an dich weitergeleitet haben. Für dein eigenes Funkgerät: Akku, Grundrauschen, TX- und RX-Sendezeit, RX-Fehler und Pakete pro Stunde. Mit mehr als einem Funkgerät folgen Akku, Grundrauschen, Sendezeit und RX-Fehler der **Funkgerät**-Auswahl des Dashboards; Pakete pro Stunde gelten immer für das Standard-Funkgerät.
  - **Wert** zeigt den neuesten Messwert mit Einheit und Alter. **Anzeige** zeigt ihn auf einer Skala (dein **Minimum** und **Maximum**, sonst der übliche Bereich des Messwerts) und färbt sich orange außerhalb von **Warnen unter** und **Warnen über**. **Diagramm** zeichnet den Messwert über den Zeitraum des Dashboards oder einen eigenen **Zeitraum**. **Status** zeigt **OK**, **Warnung** (außerhalb der Schwellen) oder **Veraltet** (der neueste Messwert ist älter als **Veraltet nach**; bei Zuletzt gehört zählt nur das Alter).
  - Entitätskarten lesen nur, was RTFM-EV bereits gespeichert hat: Sie fragen einen Knoten nie nach Telemetrie und fragen SNMP nie ab. Ist nichts gespeichert, sagt die Karte das und verlinkt dorthin, wo das Sammeln eingeschaltet wird: die Infoseite des Knotens (Telemetrie verfolgen, Node watch), die SNMP-Seite des Knotens oder den Sensor (Telemetrie-Push).
  - Eine Karte speichert den öffentlichen Schlüssel und den Namen des Knotens. Auf einer Installation importiert, die diesen Schlüssel nicht kennt, zeigt die Karte **Knoten auf dieser Installation nicht bekannt** mit dem Namen; wähle in den Karteneinstellungen einen Knoten, die Suche beginnt dort mit diesem Namen.
- Der Zeitraum oben gehört zum Dashboard und wird mit ihm gespeichert, für Karten, die Daten über die Zeit zeigen.
- Das Menü **...** hat **Umbenennen**, **Duplizieren**, **Datei exportieren** (eine `.json`-Datei), **Code kopieren** (ein `RTFMDASH1:`-Textcode zum Einfügen anderswo) und **Löschen**. Das integrierte Dashboard **Mein Knoten** hat statt Umbenennen und Löschen **Auf Standard zurücksetzen**.
- **Importieren** auf der Seite Dashboards nimmt eine solche Datei oder einen solchen Code und fügt ihn als neues Dashboard hinzu. Zuerst siehst du den Namen und die Zahl der Karten. Eine Datei aus einer neueren RTFM-EV-Version wird mit einer Meldung abgelehnt; Karten, die diese Version nicht kennt, bleiben erhalten, werden als "von dieser Version nicht unterstützt" angezeigt und unverändert wieder exportiert. Kanalschlüssel sind nie Teil eines Exports.
- Auf einem Telefon stehen die Karten untereinander in einer Spalte, von oben nach unten und von links nach rechts wie auf dem Desktop. Im Bearbeitungsmodus kannst du dort die Reihenfolge und die Höhe der Karten ändern; das vollständige Layout bearbeitest du auf einem breiteren Bildschirm.

#### App-Karten

Diese Karten zeigen Ansichten aus anderen Teilen der App. Jede Karte hat Einstellungen (das Zahnrad im Bearbeitungsmodus).

- **Pakettypen**, **Anfragevolumen** und **Spam & Bots-Verlauf**: die Diagramme aus Mesh Health. Sie folgen dem Zeitraum des Dashboards oder einem eigenen Zeitraum aus den Karteneinstellungen. Pakettypen kann nach Typ, Route oder Hash-Größe aufteilen, als Linien oder gestapelt; der Spam-Verlauf zeigt Anzahlen oder Anteile.
- **SNMP-Werte**: die neueste gespeicherte SNMP-Abfrage eines gewählten Knotens, als Liste oder im breiten Dashboard-Layout der SNMP-Seite. Die Karte liest nur gespeicherte Abfragen; jetzt abfragen geht auf der SNMP-Seite.
- **Karte**: eine kleine Karte um dein eigenes Funkgerät oder einen gewählten Knoten, mit wählbarer Zoomstufe.
- **Kanal-Feed**: die Nachrichten eines Kanals, wie in einer Mesh Deck-Spalte, laufend aktualisiert. Wähle, welche Arten von Nachrichten ausgeblendet werden (Spam, Duplikate und so weiter). Ein Export behält nur den Namen des Kanals: Nach einem Import wird ein Hashtag-Kanal über seinen Namen wiedergefunden, wenn es ihn auf dieser Installation gibt, und ein privater Kanal muss in den Karteneinstellungen neu gewählt werden.
- **Node watch**: die Knoten, die du beobachtest, und ihre offenen Meldungen, Knoten mit Meldungen zuerst. Eine Einstellung zeigt nur Knoten mit Meldungen.

Eine Karte über einen Knoten merkt sich dessen Schlüssel und Namen. Nennt eine importierte Karte einen Knoten, den diese Installation nicht kennt, steht dort "Knoten auf dieser Installation nicht bekannt" mit dem früheren Namen; wähle einen Knoten in den Karteneinstellungen.

Dashboards lesen nur Daten: Nichts darauf wird über Funk gesendet. Die einzige Ausnahme ist die Karte **Befehlszeile des Funkgeräts**, die Befehle auf deinem eigenen Funkgerät ausführt, wie auf der Seite Mein Knoten.

### Notrufe

RTFM-EV löst einen Alarm aus, wenn eine empfangene Nachricht ein Notruf ist. Es hört nur zu: Es sendet nie ein SOS, bestätigt keines über Funk und leitet keines weiter.

- **MECP**-Nachrichten (`MECP/<Schwere>/<Codes> [Text]`, wie mesh-client und andere MECP-Apps sie senden): **MAYDAY** (0) und **DRINGEND** (1) lösen einen Alarm aus. **SICHERHEIT** (2), **ROUTINE** (3) und Übungen (Code `D01` oder `D02`) bekommen nur eine Markierung im Chat. Eine Nachricht über 200 Bytes oder in anderer Form ist kein MECP.
- **FieldMesh** `!SOS`-Nachrichten lösen nur in einem Kanal einen Alarm aus, dessen Name "sos" enthält; in anderen Kanälen bleiben sie normale Nachrichten.
- Ein **Stichwort** am Anfang einer Nachricht (wie bei MCLite, Standard `SOS`, Groß- und Kleinschreibung egal) ist aus, bis du es einschaltest, weil es auch auf normalen Chat passt.

Ein Alarm zeigt einen roten Balken über dem Chat mit Absender, Kanal, den Codes wie gesendet und dem Text, mit **Nachricht öffnen**, **Auf Karte zeigen** (wenn die Nachricht eine Position hat), **Bestätigen** und **Alle bestätigen**. Die Nachricht bekommt eine rote Markierung im Chat. Der Browser spielt eine Sirene, Web Push sendet eine Benachrichtigung, die auf dem Bildschirm bleibt, und der Desktop-Assistent sagt es an. Ein Alarm ertönt und wird gepusht, auch bei stummgeschalteten Unterhaltungen, bei Unterhaltungen ohne Push und in Ruhezeiten, und Spam Guard und die Ausblendfilter halten ihn nicht auf. Deine eigene Sperrliste schon: Ein gesperrter Absender löst keine Meldung aus. Mehr als drei Alarme eines Absenders in 10 Minuten oder mehr als fünf von irgendwem in einer Minute bleiben ohne Sirene und Push im Balken stehen, weil Namen gefälscht werden können. Bestätigen ist lokal, es wird nichts gesendet.

Die Formate, das Stichwort und Web Push für Alarme schaltest du unter **Einstellungen > Benachrichtigungen und Ton > Notrufe** (gilt für jeden Browser), zusammen mit der Sirene dieses Browsers, ihrer Lautstärke und **Sirene testen**.

### Standorte und Kontakte teilen

- Die Standort-Schaltfläche (Stecknadelsymbol) in der Chat-Kopfzeile fügt den Standort deines Funkgeräts, den Standort dieses Knotens oder einen auf einer Karte gewählten Punkt ein.
- Ein Kontakt-Tag in einer Nachricht erscheint als Chip mit **Kontakt hinzufügen**. **Teilen-Tag kopieren** in der Info eines Kontakts kopiert ein Tag zum Einfügen.
- Unter **Chat-Erkennung** in Einstellungen > Nachrichten und Chat schaltest du klickbare Links, Link-Vorschauen (der Server ruft die verlinkte Seite ab), die Erkennung öffentlicher Schlüssel und die Erkennung von Koordinaten ein.

### Optionen pro Unterhaltung

Die Glocke in der Chat-Kopfzeile öffnet die Benachrichtigungseinstellungen: Hinweise, solange der Tab offen ist, Web-Push-Benachrichtigungen bei geschlossenem Browser (braucht HTTPS), das Stummschalten der Töne dieses Chats und **Kanal stummschalten**. **Nachrichten filtern** blendet Nachrichten nach Hop-Größe aus. Weitere Schaltflächen in der Kopfzeile sind unter anderem Favorit, eine Regions-Überschreibung, Pfaderkennung und Direct Trace.

Unten im Infobereich eines Kanals sendet **Kanaldaten senden (Entwickler)** ein binäres Datagramm per Flood an den Kanal: einen Datentyp in Hex (0001-FFFF; FF00-FFFF sind zum Testen frei) und bis zu 165 Bytes Inhalt in Hex. Es geht sofort auf Sendung und wird nicht gespeichert.

<!-- id: contacts-nodes -->

## Kontakte und Knoten

### Kontaktinfo

Klicke auf einen Avatar oder Namen, um die Info eines Kontakts zu öffnen. Am Computer ist das eine ganze Seite mit drei Spalten (Identität & Aktionen, Deine Daten & Telemetrie, Netzwerk & Aktivität). Auf dem Telefon öffnet sie sich als Seitenbereich. Du siehst unter anderem:

- Typ, öffentlichen Schlüssel, zuletzt gehört, Entfernung, Hops und Route.
- **Nachrichtenrouten (bewertet):** die Routen, die deine Direktnachrichten genommen haben, sortiert nach Zustellung und Geschwindigkeit. Nur zur Information.
- **Positionen** im Zeitverlauf, **Letzte Ankündigungspfade** und die nächsten Repeater nach Hops und nach Entfernung. Die Listen der Positionen, TEAM-Baken und Tracker-Positionen haben einen Schalter **Neueste zuerst / Älteste zuerst**.
- **Schleifen (48 h):** gespeicherte Pakete, deren Pfad in den letzten 48 Stunden zweimal an diesem Knoten vorbeikam, nach Art, mit den neuesten (siehe **Schleifen** unter Mesh-Zustand). Repeater zeigen es immer, andere Kontakte nur, wenn eine Schleife auf sie zeigt.
- **Scope-Prüfung (48 h):** bei Repeatern die Regionen, die er angibt, neben den Regionen, die in den letzten 48 Stunden von ihm gehört wurden (siehe **Scope-Prüfung** unter Mesh-Zustand). **Keine Liste** heißt, dass noch keine Regionsantwort von ihm gespeichert ist.
- **Auch bekannt als**, wenn ein Kontakt mehrere Namen verwendet hat.
- Notizen, Besitzerinfo, einen manuellen Ersatzstandort, eine abweichende Akkuchemie und eine abweichende Stromquelle (Automatisch erkennt sie am Namen), alles auf dem Server gespeichert.
- **Node watch:** diesen Knoten auf Stille, einen schwachen Akku oder ein schwächeres Signal beobachten (siehe **Node watch** unten).
- **Funk-Belegung:** Auto, Anheften (immer auf dem Funkgerät halten) oder Nur App (nie aufs Funkgerät laden).
- **Telemetrie-Freigabe:** was dein Funkgerät teilt, wenn dieser Kontakt Telemetrie anfragt.
- **Kontaktlink:** einen `meshcore://`-Link anzeigen oder kopieren.
- **Name über Analyzer auflösen** für Kontakte, die nur über den öffentlichen Schlüssel bekannt sind. Nur dieser Schlüssel wird an die Seite gesendet.
- Links zu eingerichteten Analyzern, **Triangulieren** und das Blockieren von Schlüssel oder Namen. Die Chat-Kopfzeile eines Kontakts hat dieselbe Suche als Symbol, und die Paketdetails haben **Absender auf** einer Website **nachschlagen**, wenn das Paket einen vollständigen Absenderschlüssel ergab.

Favorisierte Kontakte bleiben auf dem Funkgerät geladen, damit es ihre Direktnachrichten bestätigen kann.

### Kontaktübersicht

**Bibliothek > Kontaktübersicht** zeigt jeden Kontakt, den die App kennt, in einer Tabelle: Name, Typ, öffentlicher Schlüssel (gekürzt, mit Kopierknopf), zuletzt gehört, zuerst gehört, Hops (**Flood**, wenn keine Route gespeichert ist), auf dem Funkgerät (mit **Fest** oder **Nur App**), Favorit, blockiert und Gruppen. Suche nach Name, eigenem Namen oder Schlüssel, filtere nach Typ, Status und Gruppe, und klicke auf eine Spaltenüberschrift zum Sortieren; ein weiterer Klick dreht die Reihenfolge um. Auf einem Telefon werden die Zeilen zu Karten mit einem Menü **Sortieren nach**. Ein Name öffnet die Kontaktinfo.

Hake Kontakte an (das Kästchen in der Kopfzeile wählt alles Angezeigte), um sie gemeinsam zu bearbeiten: **Favorit**, **Kein Favorit**, **Blockieren**, **Entsperren**, **Zu Gruppe hinzufügen...**, **Aus Gruppe entfernen...**, **Auf dem Funkgerät...** (Automatisch, Fest, Nur App) und **Löschen** (mit derselben Wahl wie beim einzelnen Löschen: nur den Kontakt oder alles über den Knoten). Favorit, Funkgerät, Blockieren und Löschen fragen vorher nach. Favoriten werden auch in die Kontaktliste des Funkgeräts geladen, Nur App nimmt Kontakte bei der nächsten Synchronisierung heraus, und Löschen entfernt Kontakte, die auf dem Funkgerät sind, auch dort; das sind Änderungen am eigenen Funkgerät, nichts wird gesendet. Ein langer Lauf zeigt den Fortschritt, und fehlgeschlagene Kontakte stehen mit dem Grund in einer Liste. Um eine ganze Reihe von Kontakten anzuhaken, hake einen an und klicke mit Umschalt auf einen anderen: alles dazwischen folgt.

**CSV** und **JSON** exportieren die angehakten Kontakte, oder alles, was die Filter zeigen, wenn nichts angehakt ist: die Felder der Tabelle plus eigener Name, Notizen, Besitzer, Besitzerschlüssel, Positionen und Stromquelle. Kontakte haben nur öffentliche Schlüssel, die Datei enthält also nichts Geheimes.

**Kontakt hinzufügen** und **Link importieren** öffnen den Dialog Neue Nachricht auf den Kontakt-Tabs. **Blockiert und Aufräumen** enthält die blockierten Schlüssel und Namen mit **Entsperren**, das Massenlöschen nach Datum und die Namenssuche für unbenannte Kontakte.

### Eigene Namen

Gib einem Kontakt mit dem Stift in seiner Zeile oder neben dem Namen in der Kontaktinfo einen eigenen Namen. Er erscheint überall in der App (Seitenleiste, Chat, Kontaktinfo, Knotenkarte, Suche, Benachrichtigungen), der Name, den der Knoten sendet, steht darunter als "Sendet Advert als ..." und bleibt auffindbar, und Adverts ändern ihn nie. **Gesendeten Namen verwenden** entfernt ihn. Ein eigener Name wird nie gesendet: ein Klick auf einen Absender und eine Antwort in einer Direktnachricht erwähnen den gesendeten Namen.

### Node watch

Node watch meldet dir, wenn ein Knoten, der dir wichtig ist, verstummt, einen schwachen Akku hat oder mit einem schwächeren Signal gehört wird. Es wertet nur Daten aus, die RTFM-EV schon gehört und gespeichert hat: Es pingt nicht, macht keinen Trace und fragt einen Knoten nie nach Status oder Telemetrie.

- Schalte es pro Knoten mit **Diesen Knoten beobachten** in der Karte **Node watch** auf der Kontaktseite ein. Jeder Kontakt kann beobachtet werden. Standardmäßig wird nichts beobachtet, auch keine Favoriten. Auf der Seite **Beobachtung** (Überwachung) kannst du auch einen Knoten hinzufügen und eine Beobachtung bearbeiten oder beenden.
- **Nicht gehört seit**: Der Knoten wurde so viele Stunden nicht gehört (ein Advert, eine Nachricht oder ein Paket, das er zu uns weitergeleitet hat). Standard sind 24 Stunden für Repeater und Room-Server und 72 Stunden für andere Typen. Zeit, in der das Funkgerät getrennt oder der Server aus war, zählt nicht. Wird der Knoten wieder gehört, bekommst du eine Meldung, dass er zurück ist.
- **Akku bei oder unter**: Der neueste gespeicherte Akkuwert (Telemetrie eines Repeaters oder Kontakts, oder eine SNMP-Abfrage, die als Telemetrie dient) liegt bei oder unter dem Prozentwert oder der Spannung, standardmäßig 20 % oder 3,5 V. Lass ein Feld leer, um es nicht zu nutzen. Der Prozentwert folgt der Akkuchemie des Knotens. Werte älter als 7 Tage werden nicht bewertet. Die Meldung endet, sobald der Akku 5 Punkte und 0,1 V über den Schwellen liegt.
- **SNR-Abfall**: Der Median-SNR der Pakete, die dieser Knoten in den letzten 24 Stunden zu uns weitergeleitet hat, liegt die eingestellte Zahl an dB (Standard 6) unter dem Median der 7 Tage davor. Beide Zeiträume brauchen mindestens die eingestellte Zahl an Empfängen (Standard 20). Nur für Repeater und Room-Server, deren Präfix kein anderer bekannter Repeater teilt. Die Meldung endet, sobald der Abfall 2 dB kleiner ist als die Schwelle.

Der Server prüft alle 5 Minuten, auch wenn kein Browser offen ist. Ein Zustand meldet sich einmal und bleibt offen, bis er endet; derselbe Zustand, der innerhalb von 6 Stunden erneut auftritt, wird ohne Push und Assistentenzeile gespeichert. Meldungen gehen an Web Push (ein- oder ausschalten unter **Einstellungen > Benachrichtigungen und Ton > Node watch**; der Text ist in der Sprache des Browsers, der die App zuletzt geöffnet hat) und an den Desktop-Assistenten (**Beobachtete Knoten und Routen** unter **Informiere mich über**). Die Seite **Beobachtung** listet die beobachteten Knoten mit ihrem Zustand und die letzten Meldungen.

### Routing-Override

Klicke auf die Routenangabe neben dem Namen eines Kontakts (zum Beispiel die Hop-Anzahl oder "flood"), um **Routing-Override** zu öffnen. Du kannst Flood erzwingen, Direkt erzwingen oder einen festen Pfad aus kommagetrennten Hop-IDs mit 1, 2 oder 3 Bytes eingeben. Lösche den Override, um zur gelernten Route zurückzukehren. Der letzte Versuch einer unbestätigten Direktnachricht wird immer als Flood gesendet.

### Repeater

Beim Öffnen eines Repeaters erscheint ein Anmeldeformular: melde dich mit dem Passwort oder als Gast an. Das Dashboard hat dann Bereiche für Node-Info, Telemetrie, Radioeinstellungen (mit Advert-Intervallen), LPP-Sensoren, Nachbarn, ACL, Regionen und Besitzerinfo, dazu Aktionen (Zero-Hop-Advert, Flood-Advert, Uhr synchronisieren, Neustart), eine Konsole mit CLI-Zugang, den Telemetrieverlauf und einen Bereich Verlauf, der zeigt, was sich zwischen gespeicherten Momentaufnahmen geändert hat. Während du in der Konsole tippst, werden passende Befehle mit ihren Parametern und einer kurzen Beschreibung (auf Englisch) aufgelistet: die Standardbefehle von MeshCore und die der DMC-Firmware, markiert mit "(DMC)" oder "(DMC observer)": Tab ergänzt den ersten, mit den Pfeiltasten und Enter wählst du einen anderen, Escape blendet die Liste aus. Ein Vorschlag füllt nur das Eingabefeld; gesendet wird erst, wenn du auf Senden drückst. Befehle mit "serial only" funktionieren nicht über Funk. Die Konsole sendet eine Zeile genau wie getippt, auch führende Leerzeichen und eine leere Zeile; das braucht `region load` der Firmware. Für eine Zeile, die mit einem Leerzeichen beginnt, gibt es keine Vorschläge. **Alles laden** ruft alle Bereiche nacheinander ab. Die Sensor-Schaltflächen im Telemetrieverlauf (etwa Voltage Ch1) zeigen auch, was der Repeater per Live-Telemetrie-Push gesendet hat (Firmware 1.19 oder neuer), und einzelne LPP-Sensorabrufe; Spannung, Rauschpegel, Pakete und die anderen Status-Schaltflächen zeigen nur Status-Momentaufnahmen.

Nach einer bestätigten Anmeldung bleibt das Dashboard offen, wenn du die Seite im selben Tab neu lädst. Die App merkt sich nur, dass dieser Tab mit dem verbundenen Radio angemeldet ist, nicht das Passwort. Die Bereiche sind zunächst leer, und es wird nichts gesendet, bis du es anforderst. Antwortet der Repeater nicht mehr, drücke **Erneut anmelden**, um das Anmeldeformular zurückzubekommen. Eine nicht bestätigte Anmeldung, ein anderes Radio oder ein neuer Tab beginnt beim Formular. Sensor-Dashboards verhalten sich genauso; Room-Server verlangen nach dem Neuladen weiterhin eine Anmeldung.

Mit Einstellungen bearbeiten änderst du jeweils eine Repeater-Einstellung: du bearbeitest, bestätigst den genauen CLI-Befehl, er wird über Funk gesendet, und der Wert wird zur Kontrolle zurückgelesen. Für Änderungen an Frequenz, Bandbreite, Spreading Factor oder Coding Rate musst du zuerst den Namen des Repeaters eintippen, weil ein falscher Wert ihn vom Netz nehmen kann. Die Gruppe Observer-Firmware (SNMP-Agent ein/aus) funktioniert nur auf DMC-Observer- und agessaman-Observer-Firmware: nutze zuerst die eigene Schaltfläche Lesen und starte den Repeater nach einer Änderung neu.

Repeater und Room-Server mit Observer-Firmware lassen sich auch über dein Netzwerk abfragen. Auf der Kontaktseite nimmt die Karte **SNMP (LAN)** IP-Adresse, Port und Community des Nodes entgegen; **Jetzt abfragen** zeigt dann Funk-, MQTT-, Speicher- und WLAN-Werte, ohne Funk zu nutzen. SNMP muss auf dem Node eingeschaltet sein (Gruppe Observer-Firmware in Einstellungen bearbeiten, danach neu starten) und der Server muss den Node per UDP erreichen können. Schalte **Nach Zeitplan abfragen** ein, damit der Server den Node alle paar Minuten abfragt und die Ergebnisse speichert; die Karte zeigt dann ein Verlaufsdiagramm für den gewählten Wert und Zeitraum. Wenn die Home-Assistant-Integration den Repeater verfolgt, erscheinen die Werte dort auch als SNMP-Sensoren. **Node nach seiner Adresse fragen** sendet einen Befehl über Funk, um die IP abzufragen, und braucht eine Admin-Anmeldung. Die Seite **SNMP** unter Werkzeuge zeigt alle Nodes mit SNMP nebeneinander.

Companions mit meshcomod-Firmware haben dieselbe Karte. Schalte den Agent mit `set snmp on` in der Kommandozeile des Companions ein, sieh die Adresse mit `get wifi.ip` nach und trage diese IP-Adresse oder diesen Hostnamen in die Karte ein: ein Companion kann nicht per Funk danach gefragt werden. Seine Seite zeigt auch die verbundenen Clients, Kontakte und Kanäle und was sein Empfangsfilter dir vorenthalten hat. Dein eigenes verbundenes Funkgerät ist ebenfalls ein Companion-Kontakt und lässt sich genauso hinzufügen.

### Room-Server

Auch Room-Server haben eine Anmeldung mit Passwort oder als Gast, mit Telemetrie, ACL, Sensordaten, einer CLI-Konsole und einem Verlauf der ACL-Änderungen.

Ein Room-Server sendet dir die Beiträge, die neuer sind als das, was dein Funkgerät schon empfangen hat. **Jetzt synchronisieren** meldet sich erneut an, um danach zu fragen. Fehlen danach noch Beiträge (zum Beispiel nach einem Neustart des Funkgeräts oder nachdem viele Nachrichten auf einmal ankamen), öffne **Tools anzeigen** und nutze **Verlauf neu abrufen**. Damit sendet der Room-Server jeden Beitrag, den er noch gespeichert hat, erneut, bis zu 32. Beiträge, die du schon hast, werden nicht doppelt gespeichert, und deine eigenen Beiträge werden nicht zurückgesendet. Zur Bestätigung ist ein zweiter Klick nötig, weil es die Sendezeit all dieser Beiträge kostet; die Beiträge kommen in den nächsten Minuten an.

Springt die Uhr eines Room-Servers zurück (oft nach einem Neustart ohne Zeitabgleich), gelten seine neuen Beiträge als älter als das, was du schon hast, und es kommt nichts Neues an. Die Unterhaltung und die Kontaktseite des Raums zeigen dann **Die Uhr dieses Raums ist zurückgesprungen**: Das erscheint, wenn das neueste Advert des Raums, empfangen nach deinem letzten Beitrag daraus, eine Zeit trägt, die mehr als 5 Minuten vor diesem Beitrag liegt. Dafür wird nichts gesendet, es braucht also erst so ein Advert. Der Hinweis hat **Verlauf neu abrufen** (mit demselben zweiten Klick) und **Verwerfen**, das ihn für diesen Raum ausblendet, bis sich dein neuester Beitrag daraus ändert. Die App ruft nie von selbst neu ab. Der Hinweis verschwindet, wenn die Uhr des Raums diesen Beitrag wieder eingeholt hat, oder nach einem bestätigten neuen Abruf. Startet der Server neu, bevor der Raum einen neuen Beitrag gesendet hat, kann der Hinweis wiederkommen.

### Telemetrie

- Bei einem Kontakt, der kein Repeater ist, ruft **Anfordern** die Sensorwerte bei Bedarf ab, mit Verlaufsdiagrammen.
- Unter **Einstellungen > Kontakte und Kanäle** kannst du Repeater und bis zu 8 weitere Kontakte für die planmäßige Abfrage verfolgen. Um den Mesh-Verkehr zu begrenzen, teilen sich alle verfolgten Knoten eine Obergrenze von 24 Abfragen pro Tag. Mehr verfolgte Knoten bedeuten also ein längeres Intervall.

### Uhren der Nodes

Jedes Advert enthält die Zeit des Nodes, der es gesendet hat. Die Kontaktinfo zeigt das als **Uhr**: **Geht richtig** (innerhalb von 2 Minuten zu diesem Server) oder wie weit der Node vor- oder nachgeht. Ein Node, dessen Uhr nie gestellt wurde, geht Jahre nach. Zum Messen wird nichts gesendet; der Wert ist so alt wie das zuletzt gehörte Advert, und es zählen nur Adverts, die seit der Installation dieser Version gehört wurden.

Bei einem verfolgten Repeater gibt es im Bereich Telemetrieverlauf **Uhr dieses Repeaters stellen, wenn sie nachgeht**. Ist das an, prüft jede Telemetrieabfrage, die den Repeater erreicht, sein neuestes Advert und sendet einen Zeitbefehl über Funk, wenn die Uhr mehr als 2 Minuten nachgeht. Zwei Sicherungen gelten. Der Befehl geht höchstens einmal pro neuem Advert raus, und nur, wenn die meisten am letzten Tag gehörten Nodes (mindestens 5) mit der Uhr dieses Servers übereinstimmen, damit eine falsche Serveruhr nicht in Repeater gelangt. Die Repeater-Firmware stellt eine Uhr nie zurück: Ein Repeater, der vorgeht, bleibt unangetastet und wird nur im Serverlog vermerkt. Dein Funkgerät braucht Admin-Rechte auf dem Repeater (einmal mit dem Admin-Passwort anmelden).

### Pfade

- **Pfaderkennung** (Chat-Kopfzeile) sendet eine geroutete Probe, zeigt Hin- und Rückpfad und speichert die gelernte Route.
- **Direct Trace** sendet einen Trace an einen Kontakt und zeigt das SNR auf dem Hin- und Rückweg.
- Beide senden über Funk und brauchen den vollständigen Schlüssel des Kontakts.

<!-- id: map -->

## Karte

Öffne **Knotenkarte** unter Werkzeuge. Die Karte zeigt Knoten mit einem angekündigten oder manuellen Standort. Öffnest du die Karte aus einem Kontakt, über die Karten-Schaltfläche im Mesh-Zustand oder über einen `#map/focus/...`-Link, wird dieser Knoten zentriert.

### Bedienung

Oben auf der Karte steht das **Suchfeld**, darunter die gesetzten Filter als Chips: **x** auf einem Chip setzt diesen Filter zurück, **Alle zurücksetzen** setzt alle zurück, und ein Klick auf den Chip öffnet **Filter**. Links stehen vier Schaltflächen: **Ebenen**, **Filter** (mit der Zahl der aktiven Filter), **Karteneinstellungen** und **Werkzeuge**, und unten links **Legende**. In einem niedrigen Fenster gehen die Schaltflächen in einer zweiten Spalte weiter. Rechts stehen Hinein- und Herauszoomen, der Kompass (setzt Norden und Neigung zurück), **3D-Ansicht** (Karte neigen und drehen) und **Startansicht** (der Heimpunkt aus Einstellungen > Karte und Standort, sonst alle Knoten). Am Desktop öffnet ein Bereich neben den Schaltflächen und schließt mit seiner Schließen-Schaltfläche, Escape oder einem Klick auf die Karte; das Verschieben der Karte lässt ihn offen.

Die Adresse der Kartenseite enthält die Ansicht (Mitte, Zoom, Drehung, Neigung), die Grundkarte, das Zeitfenster und die ausgeblendeten Rollen, sodass ein Neuladen dieselbe Karte öffnet und du die Adresse als Lesezeichen speichern kannst. **Kartenlink kopieren** unter **Werkzeuge** kopiert diese Adresse mit den eingeschalteten Ebenen, um sie jemandem zu schicken, der diese Installation nutzt; der Link enthält die Kartenposition, teile ihn also nicht, wo deine Position privat bleiben soll. Die Einstellungen aus einem Link gelten für diesen Besuch und ersetzen deine eigenen gespeicherten Einstellungen erst, wenn du etwas änderst. Die übrigen Karteneinstellungen bleiben in diesem Browser.

Auf Telefon oder Tablet öffnen die Bereiche aus einer Leiste unten auf der Karte als Blatt über die halbe Höhe, sodass die Karte darüber sichtbar und bedienbar bleibt. Zieh den Griff nach oben (oder tippe darauf) für ein höheres Blatt, nach unten, um es zu verkleinern oder zu schließen. Die Suche ist die Lupe oben links, **Werkzeuge** der Schraubenschlüssel oben rechts; gezoomt wird mit zwei Fingern, und die Legende steht am Ende des Blatts **Ebenen**.

- **Ebenen:** Grundkarte (**Automatisch**, die Voreinstellung, ist Nova dunkel bei einem dunklen Farbthema und OpenFreeMap Positron bei einem hellen; oder wähle Nova dunkel, OpenFreeMap, OpenStreetMap, OpenTopoMap oder eine Esri-Ebene), Beschriftungen (aus, Name oder ID-Tag) und ein Schalter pro Ebene (siehe unten). Die Schaltfläche (i) erklärt eine Ebene; der Pfeil öffnet ihre eigenen Einstellungen, etwa **Spuren**. Zugeklappte Einstellungen bleiben zu. Die kleinen Karten an anderen Stellen der App (Kontaktinfo, Pfade, Traces, Dashboard-Karten) nutzen die hier gewählte Grundkarte und haben keine eigene Ebenen-Schaltfläche.
- **Filter:** **Zeitfenster** (ein fester oder eigener Zeitraum; Knoten, geteilte Standorte, Baken, Tracker, Relay-Signal und Verbindungen zeigen, was darin empfangen wurde), **Vom Server gehört** (alle, nie gehörte ausblenden oder nur nie gehörte), **Knotenrollen**, **Stromquelle** (die Einstellung am Kontakt, sonst das Strom-Symbol im Knotennamen: ⚡/🔌 Netz, 🔋 Akku, ☀️/🌞/🔆 oder das Wort "solar" für Solar, beides für Solar + Akku, kein Symbol ist Unbekannt; Knoten mit dem Namen "DTIS | ..." sind Solar + Akku), **Hops** (nur Knoten, deren zuletzt gehörtes Advert innerhalb einer maximalen Hop-Anzahl ankam, Direkt = von deinem Funkgerät selbst gehört; Knoten ohne gehörtes Advert werden ausgeblendet, solange ein Limit gesetzt ist, und geschätzte Standorte folgen dem auch), **Knoten entdecken** (nur Knoten, die seit dem Einschalten in Live-Paketen gehört wurden; wirkt, solange **Pakete visualisieren** an ist, sendet nichts) und **Knoten mit falschem Standort ausblenden** (bei 0,0 oder mehr als 300 km vom nächsten Knoten entfernt, der sie gehört hat). **Alle zurücksetzen** oben im Bereich setzt alle Filter zurück.
- **Karteneinstellungen:** Knotengröße, gleiche Knotengrößen, Neon-Knoten und eine Farbe pro Knotenrolle; Paketbogen-Breite und Spur ausblenden nach; Linienbreite Verbindungen; **3D-Gebäude in der 3D-Ansicht** (Gebäude werden gezeichnet, solange die 3D-Ansicht an ist, ab Zoom 12); und der Bildschirmschoner.
- **Werkzeuge:** **Sichtlinie**, **Reichweitenprognose**, **Kartenlink kopieren**, **GPX exportieren** (die aktuell sichtbaren Knoten als Wegpunkte) und **Vollbild**.
- **Legende:** Knotentypen und Aktualität, Pakettypen und Signal, solange Pakete gezeigt werden, und eine Zeile für jede andere eingeschaltete Ebene (Verbindungen, Akku-Abzeichen, Relay-Ringe, geschätzte Standorte, geteilte Standorte, Baken, Tracker, Analyzer-Knoten, Antennenmasten).
- **Suche:** Gib einen Teil eines Namens oder den Anfang eines Schlüssels ein und drücke Enter. Durchsucht werden alle Knoten mit Standort, auch die, die ein Filter ausblendet. Bei einem Treffer fliegt die Karte dorthin; bei mehreren bekommst du eine Liste (bis zu 8) zur Auswahl; bei keinem steht es da. Ein Knoten, den ein Filter ausblendet, steht als **Durch einen Filter ausgeblendet, trotzdem zeigen** in der Liste: wählst du ihn, steht er auf der Karte, bis du einen anderen Knoten wählst.

Die **Ebenen** sind aus, bis du sie einschaltest, und werden pro Browser gespeichert (alle Karteneinstellungen eines Browsers liegen zusammen; Einstellungen, die eine ältere Version gespeichert hat, werden beim ersten Öffnen der Karte übernommen):

- **Pakete visualisieren** (siehe unten).
- **Verbindungen** zwischen Knoten, aus Liveness, Advert-Pfaden oder dem gesamten Verkehr, mit Zuverlässigkeitsstufe und maximaler Entfernung. Verbindungen aus Advert-Pfaden und Verkehr folgen dem Zeitfenster der Karte; für ein eigenes Fenster entferne in den Einstellungen von Verbindungen den Haken bei **Wie das Zeitfenster der Karte**. Dann steht ein Chip **Verbindungen: ...** auf der Karte, und sein **x** setzt sie auf das Fenster der Karte zurück. Klicke auf eine Verbindung und dann auf **Details** für ihren Verkehrs- und Signalverlauf.
- **Telemetrie (Akku/Temp)**.
- **Geteilte Standorte:** Stecknadeln für im Chat geteilte Standorte. Klicke darauf, um zu sehen, wer sie geteilt hat, und auf **Im Chat öffnen**.
- **Baken:** Positionen, Wegpunkte und Routen von MeshCore TEAM und signalk-meshcore in Kanälen, denen du folgst. Die neueste Position jedes Absenders ist eine Stecknadel mit einem Symbol für die Art des Absenders (Boot, autonomes Funkgerät oder Person), und Wegpunkte tragen ihr TEAM-Typsymbol; schalte **Spuren** ein, um seine Spur über das Zeitfenster zu zeichnen. Klicke auf eine Stecknadel für Batterien, Status und **Im Chat öffnen**. Ein Kontakt, der solche Baken gesendet hat, bekommt außerdem einen Abschnitt **Baken-Verlauf** in den Kontaktinfos.
- **Senden im TEAM-Format:** in einem privaten Kanal kann **Share location > Auf Karte auswählen** einen MeshCore-TEAM-Wegpunkt statt einer Standortmarkierung einfügen. **Einstellungen > Integrationen > MeshCore-TEAM-Bake** kann die Position dieses Funkgeräts als TEAM-Bake auf einem privaten Kanal in einem festen Intervall senden. Das ist standardmäßig aus und sendet jedes Mal über das Funkgerät. Setze **Schiffstyp** in den Kontaktinfos, um einem Boot ein eigenes Kartensymbol zu geben.
- **Tracker:** ATAK-Nutzer mit dem ATAK-Plugin für MeshCore (TAK-MESHCORE) und schnelle GPS-Baken von MeshCore SAR. ATAK-Nutzer erscheinen in ihrer Teamfarbe; schalte **Spuren** ein für ihre Tracks, und Kartenobjekte, die sie teilen, erscheinen als violette Punkte. Für ATAK zuerst den Kanal `ATAK_DATA` mit dem Schlüssel `A3741E6A529CCF31D04B89FE1763B82D` hinzufügen; wenn die ATAK-Nutzer im Plugin ein Verschlüsselungspasswort setzen, ist ihr Verkehr nicht lesbar, und der Tracker-Abschnitt zeigt, wie viele Nachrichten das waren. Ihre GeoChat-Nachrichten erscheinen in diesem Kanal. MeshCore-SAR-`S:`-Markierungen werden Standortkarten im Chat und stehen unter **Geteilte Standorte**. Ein Kontakt, der SAR-Baken gesendet hat, bekommt einen Abschnitt **MeshCore-SAR-Positionen** in den Kontaktinfos.
- **Companion-Brücke:** die MeshCore-App kann sich per TCP mit RTFM-EV verbinden, als wäre es dein Funkgerät: sie sieht deine Kontakte, Kanäle und neuen Nachrichten und sendet über RTFM-EV. Funkeinstellungen, Schlüssel und CLI bleiben außer Reichweite. Das schaltet der Administrator des Servers ein (eine Umgebungsvariable, siehe README_ADVANCED); **Einstellungen > Integrationen > Companion-Brücke** zeigt, ob sie läuft und welche Apps verbunden sind.
- **TAK Stream:** der Server kann ATAK / WinTAK auch mit deinen Knoten und Trackern versorgen. Das schaltet der Administrator des Servers ein (eine Umgebungsvariable, siehe README_ADVANCED); **Einstellungen > Integrationen > TAK Stream** zeigt, ob es läuft.
- **Geschätzte Standorte:** geschätzte Positionen für Knoten ohne Standort, platziert nahe dem/den lokalisierten Repeater(n) in ihren Advert-Pfaden oder, wenn direkt gehört, nahe deinem eigenen Funkgerät; als hohle Markierungen auf jeder Zoomstufe, beschriftet gemäß der Karteneinstellung Beschriftungen. Sie nutzen immer Knoten, die in den letzten 24 Stunden empfangen wurden, nicht das Zeitfenster. Werden nie gespeichert oder gesendet.
- **Relay-Signal:** Ringe um Relays, die Flood-Pakete an dein Funkgerät weitergegeben haben, eingefärbt nach durchschnittlichem SNR.

**Analyzer-Knoten** zeigt Knoten aus einem externen Knotenverzeichnis. Dieses Verzeichnis wird nur gefüllt, wenn **Externe Analyzer-Knotenebene** in Einstellungen > Karte und Standort eingeschaltet und synchronisiert ist. **Knotenquelle** legt fest, woher es kommt:

- **MeshCore-Karte (Standard):** alle Knoten von map.meshcore.io, weltweit. Die Liste ist groß: etwa 20 MB Download und 60 MB entpackt pro Synchronisierung, und der Server braucht beim Import einige hundert MB Arbeitsspeicher.
- **Analyzer (eigene URL):** die Knotenliste eines MeshCore Analyzers. Trage **URL der Knotenliste des Analyzers** ein (meist die Adresse des Analyzers mit `/api/nodes` am Ende).

Die Zeile unter den Einstellungen sagt, woher die Knoten im Cache stammen. Eine andere Quelle ändert den Cache erst bei der nächsten Synchronisierung (**Jetzt synchronisieren** oder das automatische Intervall). **Auf Standard zurücksetzen** geht zurück zur MeshCore-Karte.

### Pakete visualisieren

Schalte **Pakete visualisieren** ein, um Pakete als animierte Bögen und Impulse über die Karte wandern zu sehen. Mit einer Wiedergabeleiste kannst du abspielen, pausieren, die Geschwindigkeit ändern, springen und zu live zurückkehren. Ihre Einstellungen unter **Ebenen** regeln Impulse, Leuchten, Glättung und den **Geiger-Ton**; Bogenbreite und Spur ausblenden stehen unter **Karteneinstellungen**. Auf einem Telefon nutzt die Leiste zwei Zeilen. **Knoten entdecken** unter **Filter** zeigt nur Knoten, die seit dem Einschalten in Live-Paketen gehört wurden; es sendet nichts.

### Startansicht und Pop-ups

**Einstellungen > Karte und Standort** legt fest, wo die Karte öffnet: alle Knoten im Bild, ein fester Heimatstandort mit Zoomstufe oder deine letzte Position. Klicke auf einen Knoten für Details, Telemetrie, einen Link zur Unterhaltung und Schaltflächen für **Nachricht** (oder **Room öffnen**), **Details** und **Besitzer anschreiben**. **Mehr** enthält **Sichtlinie von hier**, **Reichweitenprognose von hier** (öffnet die Reichweitenprognose mit diesem Knoten als Standort), **Umkreisen** und **Überflug** (der Bildschirmschoner, ab diesem Knoten) und **Triangulieren**.

### Sichtlinie

**Sichtlinie** (unter **Werkzeuge** auf der Karte) zeigt, ob sich zwei Punkte über das Gelände sehen können. Klicke auf die Karte oder einen Knoten für Punkt **A**, dann für Punkt **B**. Ziehe eine Nadel, um sie zu verschieben; ein dritter Klick beginnt neu. **Sichtlinie von hier** (unter **Mehr** in einem Knoten-Pop-up) beginnt mit diesem Knoten als A. Dieselbe Ansicht öffnet sich aus den Kontaktinfos (**Sichtlinie zu mir**, von der Position deines Funkgeräts zum Kontakt) und aus der Route in der Pfadansicht einer Nachricht (**Sichtlinie** bei einem Hop, vom Knoten davor).

Stelle an beiden Enden die Antennenhöhe über dem Boden ein (standardmäßig 2 m) und die Frequenz (standardmäßig die deines Funkgeräts). Das Diagramm zeigt den Boden mit der Erdkrümmung (k = 4/3), die gerade Linie zwischen den Antennen, die erste Fresnelzone und ihre 60-%-Linie. Das Urteil ist **Frei**, wenn auf dem ganzen Pfad mindestens 60 % der ersten Fresnelzone frei sind, **Fresnelzone behindert**, wenn die Linie selbst frei ist, aber weniger als 60 % der Zone, und **Blockiert**, wenn der Boden über die Linie ragt. Es nennt den schlechtesten Punkt mit seiner Entfernung von A und wie weit der Boden über oder unter der Linie liegt, und zeigt die Entfernung und die Freiraumdämpfung. Ein Pfad kürzer als vier Höhenpixel der genutzten Quelle (etwa 93 m mit dem weltweiten Gelände, wenige Meter mit AHN) oder kürzer als zehn Wellenlängen des Funksignals (etwa 3,4 m bei 869 MHz) zeigt **Zu kurz zum Prüfen** statt eines Urteils: Die Höhendaten und die Fresnel-Formeln sagen in diesem Maßstab nichts aus. **Teilen** (im Panel des Kartenwerkzeugs und im Sichtlinien-Fenster, das sich aus einem Kontakt oder einem Hop öffnet) erstellt ein Bild des Ergebnisses: beide Enden, das Urteil, die Entfernung, die Freiraumdämpfung, die Antennenhöhen und die Frequenz, das Diagramm mit Legende und die Hinweise darunter. **Meine Position verbergen** lässt die Koordinaten weg und behält die Knotennamen.

Grenzen: die Höhe ist blanker Boden aus einem digitalen Höhenmodell, gelesen mit etwa 24 m pro Pixel in den Niederlanden (gröber bei langen Pfaden), ohne Gebäude oder Bäume, ein freies Ergebnis verspricht also keine funktionierende Verbindung. Knotenpositionen sind wie angekündigt. Die Höhenkacheln kommen aus dem Internet (AWS-Open-Data-Geländekacheln, dieselbe Quelle wie die 3D-Ansicht von Wardrive), dieser Server sieht also, welches Gebiet du prüfst. Über das Funkgerät wird nichts gesendet.

**Einstellungen > Karte und Standort > Höhe für die Sichtlinie** wählt eine andere Quelle: **AHN Boden** (blanker Boden mit 0,5 m, Niederlande), **AHN Oberfläche** (0,5 m mit Gebäuden und Bäumen), **AHN Boden + 3D-BAG-Gebäude** (blanker Boden plus jedes Gebäude, das der Pfad kreuzt, an seinem höchsten Dachpunkt; keine Bäume) oder **Eigener Kachelserver** (eine XYZ-URL mit {z}, {x} und {y}, Terrarium oder Mapbox Terrain-RGB, bis zum eingestellten Zoom; der Server muss CORS erlauben). AHN kommt von PDOK und 3D BAG von 3dbag.nl; dein Browser holt sie, also sehen diese Server, welches Gebiet du prüfst. Im Ausland und auf Wasser hat AHN keine Daten: Diese Punkte nutzen das weltweite Gelände, und die Hinweise unter dem Diagramm sagen, wie viele. Mit AHN zählen die Antennenhöhen ab dem blanken Boden am Knoten; mit dem Oberflächenmodell oder 3D BAG zählt das eigene Gebäude des Knotens als Hindernis, gib also die echte Antennenhöhe über dem Boden ein.

### Reichweitenprognose

**Reichweitenprognose** (unter **Werkzeuge** auf der Karte, neben Sichtlinie) zeigt als Kartenebene, wo ein Knoten an einem Standort gehört werden könnte. Auf die Karte oder einen Knoten klicken, um den Standort zu setzen, einen Knoten nach Namen suchen, **Mein Funkgerät** nutzen oder Koordinaten eingeben (Breite, Länge). Die Nadel lässt sich verschieben. Dieses Werkzeug und Sichtlinie schalten sich gegenseitig aus. Die Info eines Kontakts mit bekannter Position hat unter dem Standort **Reichweitenprognose von hier**; sie öffnet die Node Map in einem neuen Tab mit der Prognose auf dieser Position.

Einstellen: **Antenne am Standort über Grund** und **Empfänger über Grund** (jeder Punkt wird in dieser Höhe geprüft), die Funkeinstellungen (standardmäßig die des eigenen Funkgeräts; **Voreinstellung** füllt sie aus der Liste), **Sendeleistung**, Antennengewinne (standardmäßig 0 dBi, damit die Prognose nicht schönt: eigene Antennen eintragen) und Kabelverluste sowie den **Radius** (5, 10, 25 oder 50 km). Das Feld zeigt die Bodenhöhe am Standort.

Für jeden Punkt im Radius liest das Werkzeug das Gelände auf der Linie vom Standort, senkt es für die Erdkrümmung ab (k = 4/3) und addiert den Freiraumverlust und den Verlust durch Beugung über das Gelände (eine gleichwertige Schneide, ITU-R P.526). Das Ergebnis wird mit dem verglichen, was die Einstellungen noch empfangen können: etwa -130 dBm bei SF8 und 62,5 kHz. Der Unterschied ist die Reserve, gezeichnet in drei Bändern: **Gut** (ab 10 dB), **Mittel** (5 bis 10 dB) und **Schwach** (0 bis 5 dB); außer Reichweite wird nicht gezeichnet. Zuerst erscheint eine schnelle Vorschau, die dann verfeinert wird; **Abbrechen** stoppt eine Berechnung. Leistung, Gewinne, Kabelverlust, Spreizfaktor oder Bandbreite ändern nur die Färbung; Standort, eine Höhe, die Frequenz oder der Radius rechnen neu. Die Coderate ändert die Prognose nicht.

Unter der Legende: wie viel der Fläche in Reichweite ist, der entfernteste Punkt in Reichweite und die bekannten Knoten im Radius mit ihrer Reserve. **Gespeicherte Studien** hält die Einstellungen (nicht die Karte) unter einem Namen in diesem Browser; daneben **Laden** und **Löschen**. **Als Bild teilen** erstellt ein Bild mit den Bändern, der Legende und den Einstellungen; mit **Meine Position verbergen** ohne Grundkarte, Koordinaten und Standortnamen.

**Wie gut stimmt diese Prognose hier** vergleicht die Prognose mit dem, was diese App gemessen hat, wenn der Standort auf einem bekannten Knoten liegt (über einen Knoten gewählt oder **Mein Funkgerät**): die direkten Verbindungen dieses Knotens mit gemessener RSSI zu einem Knoten mit Position im Radius und, mit eingeschaltetem Wardrive-Plugin, Wardrive-Empfänge direkt von diesem Knoten (gemittelt pro Zelle der Prognose), beides aus den letzten 30 Tagen. Angezeigt werden, wie viele Verbindungen oder Orte verglichen wurden, im Mittel Prognose minus gemessener Pegel (ein Plus heißt, die Prognose ist hier zu optimistisch) mit der Streuung und wie viele wirklich gehörte Verbindungen oder Orte laut Prognose außer Reichweite liegen. Bei weniger als 5 steht dort, dass das zu wenig zum Beurteilen ist. Es wird nie auf die Karte angewendet. Sendeleistung, Gewinne und Höhen aus dem Feld gelten in beide Richtungen, und Verbindungen, die nie funktioniert haben, sind nicht in den Daten. In der Liste der bekannten Knoten zeigt ein Knoten mit gemessener direkter Verbindung zum Standort auch die gemessene RSSI und SNR (oder die SNR aus der Nachbarliste eines Repeaters) und den Prognosepegel. **Gemessenes Grundrauschen meines Funkgeräts verwenden** setzt den Median des Grundrauschens, das dein Funkgerät in den letzten 24 Stunden gemessen hat, an die Stelle des thermischen Rauschens, wo es höher ist; das senkt die Empfindlichkeit und damit die Reichweite. Standardmäßig aus. Es ist das Rauschen an deinem eigenen Funkgerät: richtig für das, was es an seinem eigenen Standort hört, für jeden anderen Standort eine Schätzung.

Grenzen: eine theoretische Prognose nur aus dem Gelände, ohne Gebäude, Bäume, Rauschen oder andere Funkgeräte, für einen Hop vom Standort; ein guter Punkt kann ausfallen und ein Punkt außer Reichweite kann funktionieren. Die Geländekacheln kommen aus dem Internet (AWS Open Data oder der eigene Kachelserver aus **Höhe für die Sichtlinie**), dieser Host sieht also das geprüfte Gebiet. Ohne Geländedaten sagt das Werkzeug das und zeichnet nichts. Alles wird im Browser berechnet, und nichts wird über Funk gesendet.

**Gelände**: **Geländekacheln** (weltweit, etwa 24 m pro Zelle, ohne Gebäude und Bäume) oder, nur in den Niederlanden, **Niederlande: Gebäude und Bäume**. Letzteres liest das AHN-Höhenmodell von PDOK mit 2 bis 5 m pro Zelle (2 m bis 2 km Radius, 5 m bei 5 km; Radius 1, 2 oder 5 km): Gebäude und Bäume halten das Signal auf, Empfänger stehen auf dem Boden und die Standortantenne zählt ab dem Boden. Wasser hat keine AHN-Daten und bekommt die Geländekacheln. Außerhalb der Niederlande ist die Wahl aus; ein Standort ohne AHN-Daten bekommt eine Meldung statt einer Karte. Empfänger gelten als draußen: Wände und Verluste in Gebäuden beim Empfänger sind nicht enthalten. Liegt die Standortantenne tiefer als die Oberfläche an ihrem eigenen Punkt, fragt das Werkzeug einmal bei 3D BAG, welches Gebäude dort steht. Unter dem Dach eines Gebäudes (höchstens eine Zelle, 2 bis 5 m, von seinem Umriss) gilt sie als drinnen: dieses Gebäude ist kein Hindernis, dafür bekommt jeder Punkt einen Gebäudeeintrittsverlust (der Median nach ITU-R P.2109 für ein traditionelles Gebäude, etwa 14 dB bei 869 MHz). Sonst gilt sie als unter Bäumen: kein Gebäudeverlust, die Bäume um den Standort sind kein Hindernis, und jede Richtung bekommt einen Vegetationsverlust für die Meter darunter (ITU-R P.833: etwa 1 dB für eine einzelne Krone, höchstens 25 dB tief im Wald, bei 869 MHz; typische Werte, echte Bäume unterscheiden sich stark). Ein Bauwerk, das 3D BAG nicht kennt, zählt auch als Bäume, ebenso ein Haus, das an die Bäume um den Standort grenzt. Das Panel zeigt unter dem Standort, welcher Fall galt. Antwortet 3D BAG nicht, gilt der Standort als drinnen und das Panel meldet, dass die Gebäudeprüfung nicht verfügbar war, mit **Erneut versuchen**. Für eine Antenne auf dem Dach die Dachauswahl nutzen. Modelliert ist nur die Beugung über Dächer, kein Signal entlang von Straßen und keine Reflexionen an Wänden; mit der Antenne unter den Dächern ringsum fällt die Prognose daher eher zu niedrig aus. Das geprüfte Gebiet sehen diese Hosts: PDOK (die Höhen der Kreisfläche), der Host der Geländekacheln (für Wasser) und 3D BAG (nur ein Standort unter der Oberfläche und die Dachauswahl). Es bleibt ein theoretisches Modell: mit den eigenen Verbindungen unter **Wie gut stimmt diese Prognose hier** vergleichen.

**Dach (Niederlande)**: **Dach wählen** sucht das Gebäude am Standort in 3D BAG (den höchsten Dachpunkt) und den Boden in AHN und setzt die Standortantenne auf Dach plus **Mast über dem Dach**. Ohne Gebäude dort nimmt es die AHN-Oberfläche (ein Baum oder anderes Bauwerk), sonst den Boden. Das Panel zeigt Dach, Boden (Meter über NAP) und woher beides kommt; unter dem Standort steht auch die Bodenhöhe, die die Berechnung verwendet hat, mit Quelle.

**Vergleichen**: **Zum Vergleich behalten** behält die fertige Prognose (bis zu drei, A bis C, jede mit ihren damaligen Funkeinstellungen). **Auf der Karte zeigen** wechselt zwischen **Aktuell**, jeder behaltenen Prognose, **Unterschied** (wo nur eine von zweien erreicht und wo beide erreichen, mit **Von** und **Nach** bei dreien) und **Bestes aus** (die höchste Reserve aller, etwa für einen geplanten zweiten Repeater). Die Flächen in km² stehen darunter. Behaltene Prognosen verschwinden, wenn das Werkzeug schließt.

**Exportieren und teilen**: **GeoJSON** und **KML** speichern die Bänder, die die Karte zeigt (oder die Vergleichsansicht), als Flächen für QGIS, geojson.io oder Google Earth. **Link kopieren** kopiert einen Link zu dieser Karte, der das Werkzeug mit denselben Einstellungen öffnet; er funktioniert nur auf diesem RTFM-EV. **Parameter kopieren** kopiert die Einstellungen als Text, den ein anderes RTFM-EV mit **Parameter einfügen** übernehmen kann (ein eingefügter Link geht auch). Link und Parameter enthalten die Position des Standorts (nicht den Namen): nur teilen, wenn das in Ordnung ist. Beim Öffnen werden die Höhen dieses Gebiets erneut von denselben Hosts geladen.

<!-- id: tools -->

## Werkzeuge

Der Abschnitt Werkzeuge in der Seitenleiste enthält diese Ansichten, nach Aufgabe gruppiert: Chat-Werkzeuge, Karte, Überwachung, Paket-Tools, Netzwerk und Geräte, Schutz und Bibliothek. Ein Klick auf eine Gruppenüberschrift klappt die Gruppe ein; die Seitenleiste merkt sich das. Mit Seitenleiste anpassen kannst du die Gruppen verschieben, Werkzeuge innerhalb ihrer Gruppe umsortieren oder Werkzeuge ausblenden. Die Befehlspalette (Strg+K) zeigt dieselben Seiten unter denselben Gruppen, in derselben Gruppenreihenfolge.

### Mein Knoten

Statistiken zu deinem eigenen Funkgerät: Gerätedaten (Frequenz, Bandbreite, Modell, Firmware) und Diagramme über einen wählbaren Zeitraum, von 20 Minuten bis zu einem Jahr oder einem eigenen Zeitraum. Es gibt Diagramme für Pakete und Bytes, RSSI und SNR mit Rauschpegel, **Sendezeitauslastung**, **Empfangsfehler**, gehörte Knoten, Nachbarn, Pfad-Hash-Breite, die aktivsten Kanäle und das **Radar direkt gehört**, das mit 0 Hops gehörte Knoten nach Richtung und Entfernung darstellt. Diagramme zoomst du mit dem Mausrad, verschiebst sie durch Ziehen und setzt sie per Doppelklick zurück. Die Karte **Live-Signal** zeigt die RSSI jedes Pakets, das in den letzten 2, 5 oder 15 Minuten gehört wurde, gefärbt nach Pakettyp, gegen den Rauschpegel (gestrichelte Linie). Die Anzeigen zeigen das letzte Paket (mit seiner SNR), den Rauschpegel, das stärkste Paket im Zeitfenster und den **Abstand**: wie weit das letzte Paket über dem Rauschpegel lag. LoRa kann Pakete unter dem Rauschpegel noch dekodieren, ein negativer Abstand heißt also nicht, dass ein Paket verloren ging.

Mein Knoten ist das integrierte Dashboard (oben auf der Seite Dashboards). Solange du es nicht änderst, zeigt es die Abschnitte in der hier beschriebenen Reihenfolge. Mit **Bearbeiten** verschiebst, vergrößerst oder entfernst du Karten oder fügst andere hinzu; **...** > **Auf Standard zurücksetzen** stellt das ursprüngliche Layout wieder her. Der Zeitraum wird in diesem Browser gespeichert. Siehe **Dashboards** weiter oben.

Die Diagramme für Akku, Grundrauschen und Sendezeit zeigen das aktuelle Funkgerät plus den Verlauf, den es von einem ersetzten Funkgerät übernommen hat. Gibt es mehr als ein Funkgerät oder Verlauf aus der Zeit vor der Funkgeräte-Erfassung, erscheint neben dem Zeitraum eine Auswahl **Funkgerät**: **Aktuelles Funkgerät**, ein bestimmtes Funkgerät (mit dem, was es übernommen hat) oder **Vor der Funkgeräte-Erfassung**.

### Mesh-Zustand

Jeder Tab hat eine eigene Adresse (zum Beispiel `#mesh-health/loops`), sodass du einen Tab als Lesezeichen speichern kannst; einfach `#mesh-health` öffnet den zuletzt benutzten Tab.

- **Adverts:** direkte und Flood-Adverts pro Kontakt, eine durchsuchbare Kontakttabelle, Diagramme zu Hops und Hash-Modus, eine Aktivitäts-Heatmap und Warnungen für Knoten, die zu oft adverten (nur Flood-Adverts).
- **Anfragen:** Anfrage- und Antwortverkehr, den dieser Knoten gehört hat.
- **Präfix-Kollisionen:** Kontakte, die ein Präfix des öffentlichen Schlüssels von 1, 2 oder 3 Bytes teilen. Gemeinsame Präfixe machen Hops mehrdeutig.
- **Empfang je Relay:** für mehrfach gehörte Flood-Pakete, welches Relay jede Kopie geliefert hat und mit welchem Signal. Die Summen und die Tabelle je Relay umfassen das ganze Fenster, ohne Zeilenlimit. Die Tabelle je Relay zeigt auch, wie oft die Kopie eines Relays zuerst ankam und wie viele Pakete du nur über dieses Relay gehört hast. Klappe ein Relay auf (der Pfeil vor dem Namen) für seine Aktivität und sein Signal im Zeitverlauf, Pakettypen, Anzahl Hops und letzte Kopien. Die Tabelle je Paket blättert durch gespeicherte Kopien; wähle darunter die Zeilen pro Seite. Gespeicherte Kopien werden standardmäßig 2 Tage behalten; vorher werden sie in einen stündlichen Verlauf je Relay zusammengefasst (standardmäßig 365 Tage behalten, **Relay-Verlauf stündlich** unter Datenaufbewahrung), sodass Fenster, die länger sind als die gespeicherten Kopien, weiterhin Summen und Diagramme je Relay zeigen.
- **Stromausfall:** welche Knoten bei einem Stromausfall online bleiben, basierend auf der Stromquelle jedes Knotens (die Einstellung am Kontakt, sonst das Strom-Symbol im Namen; DTIS-Knoten sind Solar + Akku). Akku- und Solarknoten bleiben online; Netz- und unbekannte Knoten fallen aus (Unbekannt zählt als Netz). Zeigt den überlebenden Anteil, die Verteilung der Stromquellen und die Inseln, die die überlebenden Knoten über gehörte Advert-Pfadlinks bilden (nur zwischen Knoten mit Standort), damit sichtbar wird, wo das Mesh zerfallen würde. Wähle Repeater + Räume oder alle Knoten und wie kürzlich sie gehört wurden. Ein Klick auf einen Spaltenkopf sortiert die Knotentabelle; die Tabelle wird mit derselben Einstellung **Max. Zeilen anzeigen** wie die Adverts-Tabelle seitenweise angezeigt, und nach dem Herunterscrollen erscheint eine Schaltfläche nach oben.
- **Spam und Bots:** Statistiken über Kanalnachrichten, die als Spam, fehlerhaft oder Duplikat markiert sind, und Nachrichten von Absendern auf einer Botliste, für den gewählten Zeitraum und wahlweise einen Kanal. Die Kacheln zeigen jede Anzahl und ihren Anteil am Kanalverkehr. **Bots** zählt Nachrichten von Absendern, die heute auf einer aktiven Botliste stehen; die Zahl der bei Ankunft markierten Nachrichten daneben ändert sich nicht, wenn sich die Listen ändern. Das Diagramm zeigt den Verlauf als Anzahl oder als Anteil. **Verursacher** hat drei Tabellen (Absender, Kanäle, Quell-Repeater), die sich per Klick auf einen Spaltenkopf sortieren und als CSV herunterladen lassen; **Max. Zeilen anzeigen** legt fest, wie viele Zeilen eine Seite zeigt (10, 25, 50, 100 oder Alle), dieselbe Einstellung wie bei Adverts und Stromausfall. **Filter** zeigt, was Spam Guard mit den bewerteten Nachrichten gemacht hat (gestoppt, wäre gestoppt worden, während nichts zurückgehalten wurde, wie im Modus Beobachten, durchgelassen, zurückgehalten, sauber), welche Art von Sperre sie erfasst hat, deine eigenen Antworten Das ist Spam und Kein Spam, die Ursache fehlerhafter Nachrichten und die Pakete je OpenHop-Regel. Ergebnisse werden ab der Version festgehalten, die diesen Reiter eingeführt hat; ältere Nachrichten zählen als ohne festgehaltenes Ergebnis. **Zusammenfassung kopieren** legt einen kurzen Textbericht in die Zwischenablage, **JSON** lädt den ganzen Bericht herunter. **Namen anonymisieren** ersetzt Absendernamen, Namen privater Kanäle und selbst geschriebene OpenHop-Regelnamen durch Codes, auf der Seite und in jedem Export, damit die Zahlen geteilt werden können. Auf diesem Reiter wird nichts über das Funkgerät gesendet.
- **Pakettypen:** empfangene Pakete im Zeitverlauf, aufgeteilt nach Payload-Typ, Route oder Pfad-Hash-Größe, mit den anderen beiden als Filter, als Linien oder gestapelt.
- **Firmware-Updates:** meshcore_fuota-Firmware-Update-Verkehr von direkten Nachbarn, gruppiert nach Update-Kampagne.
- **Schleifen:** Pakete, deren Pfad dieselbe Relay-ID mehr als einmal enthält, gefunden in den Kopien, die dein Funkgerät gespeichert hat (dieselben Kopien wie beim Relay-Empfang, standardmäßig 2 Tage aufbewahrt). Jede wiederholte ID bekommt eine Art. **Schleife**: Die ID ist 2 Byte oder länger und genau ein bekannter Knoten hat sie. **Wahrscheinlich**: Mehrere bekannte Knoten haben die ID, und einer bleibt übrig, nachdem jeder Knoten mit Standort wegfällt, der weiter als der **Längste Funkhop** von allen seinen Nachbarn im Pfad entfernt ist (ein Nachbar zählt, wenn genau ein Knoten mit Standort seine ID hat). **Möglich**: eine 1-Byte-ID, eine ID ohne bekannten Knoten oder mehr als ein verbleibender Kandidat; es können zwei verschiedene Knoten sein. Ein Paket bekommt seine stärkste Art. Die Pakettabelle markiert die wiederholten IDs im Pfad, blättert in 50er-Schritten und filtert nach Art; ein Klick auf den Pakettyp öffnet das gespeicherte Paket. Darunter zählt **Pakete mit Schleife pro Knoten** jedes Paket einmal pro Knoten; IDs, die keinem Knoten zugeordnet sind, bekommen eine eigene Zeile. **Kleinste Hop-ID** (Standard 2 Byte; 1-Byte-IDs sind meist Rauschen) und **Längster Funkhop** (Standard 80 km) werden in diesem Browser gespeichert. Es zählt nur, was dein eigenes Funkgerät gehört hat, und es wird nichts gesendet.
- **Scope-Prüfung:** pro Repeater die Regionen, die er laut eigener Angabe flutet, neben den Regionen der gescopten (Transport-Flood-)Pakete, die dein Funkgerät ihn weiterleiten hörte. Eine Kopie zählt für das Relay, von dem sie gehört wurde (der letzte Hop), wenn diese ID 2 Byte oder länger ist und genau ein bekannter Knoten sie hat; die Region wird über die **bekannten Regionen** benannt. Die Liste eines Repeaters ist die letzte Regionsantwort, die du selbst abgerufen hast: der Bereich **Regionen** auf seinem Dashboard, der Befehl `region` in seiner Konsole oder **Regionen ermitteln**. Die App speichert diese Antwort, sie bleibt also nach einem Neustart erhalten; sie fragt einen Repeater nie von sich aus nach seinen Regionen. Markierungen: eine angegebene Region, die nie gehört wurde (orange), eine gehörte Region, die er nicht angibt (rot, auch wenn er sie als gesperrt angibt), und **Unbekannter Scope**, der Anteil seiner Kopien, deren Region nicht in den bekannten Regionen steht. Ein angegebener Name, der nicht in den bekannten Regionen steht, kann im Verkehr nicht erkannt werden und wird gestrichelt statt markiert gezeigt. **Nicht gehört** heißt, dass er eine Liste hat, aber keine Kopie im Zeitraum von ihm kam; Relays, die ohne gespeicherte Liste gehört wurden, stehen hinter **Auch ... zeigen**. Nur was dein eigenes Funkgerät hörte, zählt, und es wird nichts gesendet.
- **Route watch:** Routen, die du selbst festlegst (zwei oder mehr Repeater oder Room Server in Reihenfolge), jeweils anhand der gespeicherten Paketpfade beurteilt. Siehe **Route watch** unten.
- **Trends:** Verkehr über die Zeit, die frühere Seite Mesh-Trends (`#mesh-trends` öffnet sie weiterhin). Siehe **Trends** unten.

### Route watch

Route watch meldet dir, wenn der Verkehr einer Route, die dir wichtig ist, ihr nicht mehr folgt. Eine Route sind zwei oder mehr Relays (Repeater oder Room Server) in Reihenfolge, zum Beispiel die Hops von deinem Ort zum nächsten. Es liest nur die Paketpfade, die dein Funkgerät bereits gespeichert hat (dieselben Kopien wie Empfang je Relay und Schleifen, standardmäßig 2 Tage behalten): Es sendet nie einen Trace, Ping oder eine Pfadsuche.

- Füge eine Route unter **Mesh Health > Route watch** mit **Route hinzufügen** hinzu: wähle jedes Relay nach Namen oder gib einen öffentlichen Schlüssel oder ein Hex-Präfix ein. **Route beobachten** in der Pfadansicht einer Nachricht fügt die Relays dieses Pfads hinzu, **Route beobachten** auf einer Link-Seite beide Enden des Links.
- Ein Paket folgt der Route, wenn die Relays der Route in dieser Reihenfolge in seinem Pfad stehen. Andere Hops dürfen dazwischen liegen, bis **Max. Hops erster bis letzter Knoten** (Standard 8). Mit **Die umgekehrte Reihenfolge zählt auch** (standardmäßig an) zählt auch die Gegenrichtung. Kopien eines Pakets zählen einmal.
- **Vergleichsbreite** (Standard 2 Bytes): Pfade mit schmaleren Hop-IDs werden ignoriert. Bei 1 Byte teilen sich viele Relays eine ID, Treffer können also falsch sein.
- Die Beurteilung umfasst die letzten **Fenster** Stunden (Standard 6, höchstens 24): **Gesund** mit mindestens **Pakete für gesund** (Standard 5), **deutlich** ab **Pakete für deutlich** (Standard 15) und **knapp** darunter. Mit weniger Paketen ist die Route **Ungesund**, wenn jedes Relay als Hop in einem gespeicherten Pfad gesehen wurde, und **Keine Abdeckung**, wenn eines davon gar nicht gesehen wurde. Dein Funkgerät ist der einzige Beobachter, daher zeigt eine Route außerhalb seiner Reichweite immer Keine Abdeckung.
- **Vorschau auf gespeicherten Daten** zeigt das Ergebnis vor dem Speichern, mit den passenden Paketen pro Tag.

Jede Karte zeigt eine Ampel, die Zahlen, die Relays (durchgestrichen, wenn im Fenster nicht gesehen), einen Streifen der letzten 30 Tage (UTC, der schlechteste Zustand pro Tag) und die letzten passenden Pakete, die sich in der Paketansicht öffnen. Der Server prüft alle 5 Minuten, auch ohne offenen Browser. Eine Meldung geht nur raus, wenn eine gesunde Route ungesund wird oder die Abdeckung verliert, und ein Hinweis folgt, wenn sie wieder gesund ist; erneut schlecht innerhalb von 6 Stunden nach der vorigen Meldung wird ohne Push oder Buddy-Zeile gespeichert. Ein schlechter Zustand wird erst beurteilt, wenn das Funkgerät das ganze Fenster zugehört hat, daher löst ein Neustart oder Ausfall nicht jede Route aus. Meldungen gehen an Web Push (der Schalter ist im Tab Route watch) und an den Desktop-Buddy (**Beobachtete Knoten und Routen**). Änderst du die Relays oder Zahlen einer Route, beginnen Beurteilung und Tagesstreifen neu.

### Trends

Der Tab **Trends** von Mesh-Zustand. **Historisch** zeigt gespeicherte Auswertungen: Netzwerk, Nachrichten, Aktivität, die aktivsten Kanäle, Pakete pro Stunde, Pfad-Hash-Breite, Regions-Scope, Rauschpegel und MQTT-Broker-Statistiken. **Live · diese Sitzung** zeigt Paketstatistiken. Die kurzen Zeitfenster (1, 5 und 10 Minuten sowie diese Sitzung) stammen aus deinem Browser; längere Zeitfenster werden aus der Datenbank berechnet.

### Beobachtung

Der Ort von **Node watch** (siehe oben), in der Gruppe Überwachung: der Web-Push-Schalter, die beobachteten Knoten mit ihrem Zustand und die letzten Meldungen. **Regeln bearbeiten** bei einem Knoten öffnet seine Regeln an Ort und Stelle, mit **Nicht mehr beobachten**. **Weiteren Knoten beobachten** nimmt den Namen eines Knotens (aus der Liste wählen) oder seinen vollständigen öffentlichen Schlüssel. **Route watch** bleibt ein Tab von Mesh-Zustand; die Seite hat eine Schaltfläche, die ihn öffnet. Hier wird nichts über Funk gesendet.

### Mesh-Erkennung

**Repeater ermitteln**, **Sensoren ermitteln** oder **Beide ermitteln** sendet eine kurze Erkennungsanfrage über Funk und listet die Knoten auf, die antworten. **Regionen ermitteln** fragt Repeater in der Nähe, welche Regionen sie fluten, damit du sie zu deinen bekannten Regionen hinzufügen kannst.

### Leistung

Was RTFM-EV selbst tut. **Übersicht** zeigt den Gesamtzustand (mit dem Grund, wenn etwas nicht stimmt), Laufzeit, Prozess und Host, Kacheln für CPU, Speicher, Event-Loop-Verzögerung, Asyncio-Tasks, Pakete pro Minute, Datenbank- und Funkzeiten und überfällige Hintergrundaufgaben, darunter Diagramme und Karten. Die anderen Reiter zeigen jeweils eine Karte vollständig:

- **Event-Loop:** die Verzögerung (wie lange eine bereite Aufgabe wartet) und jede Blockade von 100 ms oder mehr. Bei einer längeren Blockade zeigt die Seite, was der Prozess in dem Moment ausführte, als kurzen Stack.
- **Hintergrundaufgaben:** jede dauerhaft laufende Schleife mit Status (in Ordnung, läuft, überfällig, inaktiv, fehlgeschlagen), Intervall, letztem Lauf, Dauer und einem 24-Stunden-Streifen, dazu alle aktuellen Asyncio-Tasks.
- **Paketverarbeitung:** Pakete pro Minute und die Zeit je Schritt (Parsen, Speichern, Verarbeiten, Verteilen), mit Duplikaten, entschlüsselten und nicht entschlüsselbaren Paketen.
- **Datenbank:** Größe von Datei und WAL, belegte Leser, Wartezeit auf die Sperre und die langsamsten Datenbankaufrufe der letzten Stunde.
- **Funkverbindung:** was das Funkgerät gerade nutzt und was darauf wartet (und wie lange), wie lange Funkoperationen das Funkgerät belegen, Fehler, Neuverbindungen und die langsamsten Operationen.
- **Ausgaben:** MQTT und die anderen Fanout-Module, WebSocket-Clients, TAK Stream und Web-Push.
- **Anfragen:** die meistgenutzten API-Routen mit ihren Zeiten und Serverfehlern.
- **Logs:** die letzten Warnungen und Fehler aus dem Backend-Log.

Die Seite aktualisiert sich alle 5 Sekunden. Live, 15m und 1h kommen aus dem Speicher in 10-Sekunden-Schritten; für längere Zeiträume wird 30 Tage lang eine Zeile pro Minute gespeichert. CPU ist der Anteil eines Kerns. Speicher, Threads, offene Dateien und das Container-Limit werden unter Linux gelesen und zeigen auf anderen Systemen "–". Das Messen kostet sehr wenig, und über Funk wird nichts gesendet.

### Soundscape

Musik aus den Paketen, die dein Funkgerät hört. Starte sie mit der Klangtaste in der Kopfleiste (das Wellensymbol) oder auf der Seite **Soundscape** unter Tools; sie spielt weiter, während du zwischen Seiten wechselst, bis du sie stoppst. Dein Browser lässt eine Seite erst nach einem Klick Töne abspielen, darum startet sie nie von selbst.

Jeder Pakettyp ist eine Stimme mit einer eigenen Schleife: Adverts, Kanalnachrichten, Direktnachrichten, Acks, Pfade und Traces, Anfragen und Antworten und alles andere. Eine Schleife spielt bei ihrem Durchlauf nur, wenn dieser Pakettyp seit dem letzten Durchlauf gehört wurde, mit mehr Tönen, wenn mehr ankam. Ein klareres Signal spielt einen höheren Ton, und ein Paket mit mehr Hops hallt länger nach. Jedes Paket klingt außerdem sofort als sehr leiser hoher Ton. Ist der Absender ein Kontakt mit bekannter Position, steht der Klang links oder rechts dort, wo dieser Kontakt ist.

- **Stimmung:** neun Stile, von einer ruhigen Ambient-Fläche (Eno) über Klavier und einen Beat-Sequencer bis zu fünf Stimmungen mit Band. Jede folgt den Akkorden, der Tonart und dem Tempo eines Referenzstücks, nie seiner Melodie.
- **Musikbett:** die gehaltenen Streicher, der Puls und die Band der Stimmung. Schalte es aus, um nur die Pakete zu hören.
- **Lautstärke:** der Pegel der ganzen Soundscape.

Die Seite zeigt ein Lichtfeld: Jeder Klang ist ein Licht in der Farbe seines Pakettyps, dazu eine Zählung pro Stimme. **Vollbild** legt das Feld für eine Wandanzeige auf den ganzen Bildschirm; die Bedienung blendet nach einigen Sekunden ohne Bewegung aus. Alles entsteht im Browser, und über Funk wird nichts gesendet.

### Spam Guard

Spam Guard stoppt Kanalspam an deinem Repeater. Bewertet wird Verhalten, nie Personen oder Meinungen: derselbe Text unter mehreren erfundenen Namen, Fluten von Kopien und Repeater, über die Spam ins Mesh kommt. Schalte es unter **Einstellungen > Schutz > Spam Guard** ein; die Seite erscheint dann unter Tools.

Es startet im Modus **Beobachten**: Spam wird erkannt und angezeigt, aber nichts wird blockiert. Lass es einen Tag so laufen und prüfe, was es stoppen würde. Mit **Schützen** leitet dein Host-Repeater nicht mehr weiter, was eine Sperre erfasst. Das ändert nur dann etwas auf dem Funkweg, wenn der Host-Repeater scharf ist.

Ein **OpenHop**-Funkgerät leitet selbst weiter. Dort schreibt Schützen die Sperren in die Richtlinie des Knotens, als Regeln, deren Name mit `rtfm-spam:` beginnt, um deine eigenen Regeln herum. Deine eigenen Regeln bleiben, wie sie sind. Das Ende jedes Regelnamens sagt, woher die Sperre kommt: `(yours)` für eine, die du selbst angelegt oder behalten hast, `(duplicate)` für die übliche Duplikatunterdrückung, `(auto)` für den Rest. Nachrichten, die die eigenen Companions des Knotens senden, auch deine, werden von diesen Regeln nie zurückgehalten. Dafür werden die API-URL und das Token unter **OpenHop-Verwaltung** in den Einstellungen gebraucht, und die Richtlinien-Engine des Knotens wird eingeschaltet. Die Regeln werden wieder vom Knoten genommen, wenn du zu Beobachten zurückgehst, pausierst, Spam Guard ausschaltest oder RTFM-EV beendest. Ein privater Kanal wird auf dem Knoten erst durchgesetzt, nachdem du auf der Spam-Guard-Seite im Tab Kanäle **Auch auf dem OpenHop-Knoten durchsetzen** dafür angehakt hast, weil dabei der Kanalschlüssel auf den Knoten kopiert wird. Auf einen Knoten, auf dem schon SpamGuard läuft, wird nichts geschrieben.

- **Übersicht** zeigt den Modus, ob alles läuft und wie viel Spam gestoppt oder durchgelassen wurde. Mit mehr als einem geschützten Kanal zeigt **Diagramme zeigen für** die Diagramme eines Kanals (die Zahlen darüber bleiben für alle Kanäle). Unter Modus und Empfindlichkeit stehen **Nach dem Beobachten von selbst zu Schützen wechseln** (standardmäßig aus; ist es an, sagt die Übersicht, wann das passiert oder worauf es wartet, mit **Bei Beobachten bleiben** und **Erneut beobachten**) und **Lockdown**, für einen starken Angriff: Eine Zeit lang kommen nur bereits bekannte Namen durch. Bei einer großen Welle (viele erfundene Namen über viele Repeater gleichzeitig) startet Spam Guard selbst einen Lockdown von 15 Minuten.
- **Aktive Sperren** listet die Sperren, jeweils mit Grund und Ende. Jede automatische Sperre endet von selbst. **Automatische Sperren löschen** entfernt sie und hält sie höchstens 24 Stunden zurück, wie eine Sperre, die du selbst entfernst. **Höchstzahl an Regeln gleichzeitig** steht unter der Liste.
- **Kanäle** enthält die Kanäle, die es liest (suche einen Kanal, um ihn hinzuzufügen), jeweils mit **Gelistete Bots hier blockieren** und **Spam hier erkennen**.
- **Ausnahmen** beginnt mit **Bekannte Personen**: wen Spam Guard kennt oder noch lernt. Suche einen Namen, **Vertrauen** behält ihn dauerhaft, **Vergessen** lässt jemanden wieder als neu zählen. Darunter stehen die Ausnahmen (vertrauenswürdige Namen, vertraute Kontakte, nie vertraute Namen, Repeater, die nie gesperrt werden, erlaubte Texte). **Vertrauenswürdige Namen** ist deine eigene Liste. **Die Liste Vertrauenswürdige Namen verwenden** schaltet sie ab, gegen Spam, der einen vertrauenswürdigen Namen nachahmt: Die Namen darauf bekommen dann keine Ausnahme, aber die Liste bleibt und lässt sich weiter bearbeiten, Wiedereinschalten vertraut ihnen also wieder. Ein Name, den Spam Guard selbst als bekannt gelernt hat, bleibt bekannt. **Vertraute Kontakte** zählt den Namen jedes gespeicherten Client-Kontakts, der per Advert gehört wurde, als vertraut; die Liste folgt deinen Kontakten von selbst und lässt sich abschalten, denn jeder kann ein Advert unter jedem Namen senden. Ein Name auf **Nie vertraute Namen** wird nie gelernt oder vertraut und kommt daher nicht auf die Liste Bekannte Personen; er wird nicht gesperrt. Ganz unten stehen die Einstellungen dafür, wann ein Name als bekannt zählt. **Bekannte Personen selbst lernen** schaltet das automatische Lernen ab: Spam Guard fügt dann keine neuen Namen zu „Bekannte Personen“ hinzu und zählt keine Nachrichten, auch nicht beim Lernen aus gespeichertem Chat bei einem Start oder Reset. Namen, die schon in der Liste stehen, bleiben, bis sie ablaufen oder du auf **Vergessen** klickst, und das Risiko ist, dass neue Personen nie von selbst bekannt werden. Die Schaltfläche **Zu „Bekannte Personen“ hinzufügen** an einer eingehenden Kanalnachricht (sichtbar, solange Spam Guard an ist) macht den Absender sofort bekannt, mit Lernen an oder aus; sie wird bei einem leeren Namen oder einem Namen auf Nie vertraute Namen abgelehnt, und so hinzugefügte Namen laufen wie gelernte ab.
- Jede Schutzfunktion hat einen eigenen Tab mit ihren Einstellungen, jeweils mit einem Hinweis auf ihre Nebenwirkungen: **Sperren nach Quellrepeater**, **Sperren nach Nachrichtentext**, **Duplikate unterdrücken** und **Absendernamen**. Eine Zeiteinstellung steht im Tab der Funktion, die sie nutzt. **Langes Fenster (langsamer Spam)** und **Automatische Sperren dauern** werden von mehr als einer Funktion genutzt und stehen deshalb in jedem dieser Tabs: Es ist eine Einstellung, und eine Änderung in einem Tab gilt auch in den anderen. **Einstellungen speichern** speichert die Änderungen aller Tabs zusammen.
- **Sperren nach Quellrepeater** hat auch **Möglicherweise echt, zurückgehalten**: Nachrichten von normal aussehenden Namen, die zurückgehalten wurden. **Durchlassen** vertraut diesem Namen, **Liste leeren** macht die Liste leer. Darunter fügt **Selbst einen Repeater sperren** eine Repeater-Sperre hinzu, die für einen einzelnen Kanal gelten kann; das ergibt weniger Regeln. **Sperren nach Nachrichtentext** hat **Selbst einen Text sperren**. Ein Text, den du selbst sperrst, braucht mindestens 12 Zeichen und hält nur Namen zurück, die Spam Guard nicht kennt: Es sperrt nie, was bekannte Personen sagen. Textsperren und Repeater-Sperren, die auch bekannte Personen zurückhalten, dauern höchstens eine Woche.
- **Nachrichten** zeigt, was es gelesen hat und warum es eingegriffen hat oder nicht. Korrigiere es mit **Das ist Spam** und **Kein Spam**. Dieselben zwei Schaltflächen stehen an jeder Kanalnachricht im Chat. Bei einer erfassten Nachricht steht, von welcher Sperre und in welchem Kanal. Nachrichten, zurückgehaltene Nachrichten und die Aktivitätsliste haben je einen Schalter **Neueste zuerst / Älteste zuerst** (standardmäßig neueste zuerst). **Liste leeren** macht nur die Liste auf dem Bildschirm leer: Spam Guard nutzt diese Nachrichten weiter als Beleg.
- **Spamquellen** zeigt, über welche Repeater Spam hereinkommt. **Entfernen** nimmt einen Repeater aus der Liste, bis neuer Spam über ihn hereinkommt.
- **Botlisten** enthält die Botlisten, siehe **Botlisten** weiter unten. Dieser Tab funktioniert auch bei ausgeschaltetem Spam Guard: Die Seite zeigt dann nur diesen Tab, und die Einstellungen öffnen ihn mit **Botlisten öffnen**.
- **Einstellungen** enthält die Profile und das Beweisprotokoll. Ist **Ein Beweisprotokoll führen** an, speichert es, was es gelesen hat, und deine Antworten Das ist Spam / Kein Spam, so viele Tage wie eingestellt. Du kannst das Protokoll herunterladen, auch anonymisiert (Namen durch Codes ersetzt, zum Teilen), und es mit den Einstellungen im Formular **wiederholen**, um zu sehen, was sie gestoppt hätten. Eine Wiederholung ändert nichts. Ganz unten gibt es unter **Neu anfangen** zwei getrennte Resets: **Gelerntes vergessen** entfernt jede Sperre (auch deine eigenen), die bekannten Namen und Routen, die Spamquellen, die Listen und die Zahlen; **Einstellungen auf Standard zurück** setzt Einstellungen und Ausnahmen auf die einer neuen Installation zurück, außer den vertrauten und nie vertrauten Namen: Die bleiben.
- Zwei Einstellungen, die man kennen sollte. **Wiederholungen sperren von** legt fest, wessen Wiederholungen die Duplikatunterdrückung zurückhält: andere Namen mit demselben Text (der erste Absender darf erneut senden), nur derselbe Name oder alle. **Fehlerhafte Nachrichten als Spam behandeln** markiert Nachrichten aus zufälligen Zeichen oder von einem Absender mit nie gestellter Uhr und zählt sie als erfundenen Namen.
- Der **Wiederholungsschutz** (unter Duplikatunterdrückung) hält einen Namen zurück, der dieselbe Nachricht immer wieder sendet: nach 3 Kopien in 10 Minuten warten weitere Kopien von diesem Namen eine Stunde. Die ersten Kopien und alles andere, was er sagt, gehen weiter raus. **Unlesbaren Zufallstext als Spam behandeln** zählt kurzen sinnlosen Text von einem Namen, den Spam Guard nicht kennt, als erfundenen Namen. Ein Vorname mit angehängtem Zufallskürzel (wie `Marco-7fq2k`) zählt ebenfalls als erfunden, ein Rufzeichen hinter einem Namen nicht.
- Ein Name gilt nach drei echten Nachrichten als **bekannt**. Ein neuer Spam Guard lernt seine ersten bekannten Personen aus dem Chat, der am letzten Tag gespeichert wurde. Stammnutzer, die eine Sperre trifft, während sie über ihren üblichen Repeater kommen, zählen weiter in Richtung bekannt, und Stammnutzer, die denselben Gruß senden, sind nie eine Spamkampagne.
- **Richtlinie** gibt es nur mit einem OpenHop-Funkgerät. Es ist der Richtlinien-Editor des Knotens selbst: der Schalter der Engine, die Gruppen und die Regeln. Der Knoten filtert. Solange Spam Guard eingeschaltet ist, steht der Editor hier und nicht unter Einstellungen > OpenHop; ist Spam Guard aus, steht er wieder dort.

Ein Repeater wird geteilt. Was deiner nicht weiterleitet, verschwindet für alle dahinter, und sie können nicht sehen, warum. Es gibt bewusst keine Schaltfläche, um eine Person nach Namen zu sperren. Eine Botliste mit eingeschaltetem **Weiterleitung blockieren** ist die einzige Ausnahme: Sie hält die Namen auf, die du darauf setzt, siehe **Botlisten**.

Im Chat blendet **Spam ausblenden** im Filtermenü markierte Nachrichten aus und hält sie aus Ungelesen-Zählern und Benachrichtigungen heraus. Eine Nachricht, die die Duplikatunterdrückung als Wiederholung erfasst hat, trägt die Markierung **Duplikat**. Das ist keine Spam-Markierung, Spam ausblenden lässt sie also stehen; **Duplikate ausblenden** im selben Menü blendet sie aus.

**Profile.** Auf dem Reiter **Einstellungen** bewahrt **Profile** Sätze von Erkennungseinstellungen unter einem Namen auf, zusammen mit dem Modus. Nutze sie, wenn sich die Lage ändert: eines für eine Spamwelle, eines für eine Veranstaltung, eines für normale Tage.

- **Aktuelle als Profil speichern** legt die Einstellungen ab, die jetzt gelten.
- **Anwenden** zeigt zuerst jede Einstellung, die sich ändert, mit altem und neuem Wert. Ein Profil, das auf **Schützen** schaltet, sagt das und bittet um deine Bestätigung, denn ab dann leitet dein Repeater nicht mehr weiter, was Spam Guard blockiert.
- **In Verwendung** nennt das Profil, das du zuletzt angewendet hast. Änderst du danach eine Einstellung, steht dort **geändert**, und du kannst **Im Profil speichern** oder **Zurücksetzen** wählen.
- **Exportieren** lädt ein Profil als Datei herunter, die du weitergeben kannst. **Datei importieren** fügt ein Profil aus einer solchen Datei hinzu. Importieren wendet es nie an: Sieh dir zuerst an, was es ändert.

Ein Profil enthält nie deine geschützten Kanäle, Kanalschlüssel, Ausnahmen, die Pause oder die Einstellungen des Beweisprotokolls, und Anwenden lässt sie unberührt. Nichts schaltet von selbst. Hat das Formular darunter ungespeicherte Änderungen, speichere oder verwirf sie zuerst.

### SNMP

Alle Nodes, für die auf der Kontaktseite SNMP eingerichtet ist, in einer Tabelle. Jede Zeile zeigt Status, Name, Adresse, Zeitplan, die letzte erfolgreiche Abfrage und den letzten Fehler, dazu die wichtigsten Werte nebeneinander: Firmware-Version, Laufzeit, freier Heap, größter freier Block, verbundene MQTT-Slots, Tiefe der Paketwarteschlange, WLAN-RSSI, Grundrauschen, Empfangsfehler, letzter RSSI und letzter SNR. Ein Node, dessen letzte Abfrage fehlgeschlagen ist, ist rot mit **Fehlgeschlagen** markiert und steht oben; seine Werte sind dann die der letzten erfolgreichen Abfrage. Klicke auf eine Spaltenüberschrift, um zu sortieren.

Klicke auf eine Zeile oder den Pfeil davor, um die eigene Seite dieses Nodes zu öffnen (siehe unten). **Jetzt abfragen** fragt einen Node ab, **Alle jetzt abfragen** fragt sie nacheinander ab. Die Abfrage läuft über dein Netzwerk (UDP) und nutzt nie Funk. **Automatisch aktualisieren** liest nur neu ein, was der Server gespeichert hat, alle 10, 30 oder 60 Sekunden oder gar nicht. Wie oft ein Node abgefragt wird, legst du mit **Nach Zeitplan abfragen** auf seiner Kontaktseite fest. Klicke auf den Namen eines Nodes, um diese Seite zu öffnen.

Die Node-Seite zeigt einen Node vollständig. Oben stehen Status, Adresse, letzte erfolgreiche Abfrage und Zeitplan, dazu **Jetzt abfragen** und **Kontaktseite öffnen**. Wähle einen Zeitraum von 20 Minuten bis 30 Tagen oder **Benutzerdef.** mit Beginn und Ende. Kacheln zeigen die neuesten Werte und wie oft der Node in diesem Zeitraum neu gestartet ist. Darunter stehen Diagramme der gespeicherten Abfragen: Laufzeit, Pakete, Empfangsfehler, Sendezeit, Grundrauschen, RSSI und SNR, MQTT-Slots und Warteschlangentiefe, Speicher und WLAN-RSSI. Sie zoomen mit dem Mausrad, lassen sich durch Ziehen verschieben und zeigen Werte beim Überfahren. Alle Werte der neuesten Abfrage stehen unten. Neuere DMC-Observer-Firmware meldet auch Akku, MCU-Temperatur, Reset-Grund, doppelte Pakete, Duty-Cycle, Fehler-Flags, das Duty-Gate, Paketfilter-Verwürfe und Nachbarn; ein Wert, den der Node nicht meldet, fehlt, und ein Akku oder eine Temperatur, die das Board nicht messen kann, zeigt **k. A.**. Jeder Neustart im Zeitraum steht in einer Liste mit dem Grund, den der Node dafür angab.

Pakete, Fehler, Sendezeit und übersprungene Publishes sind Zähler, die seit dem Start des Nodes nur steigen. Mit **Zähler** auf **Raten** zeigen die Diagramme den Zuwachs zwischen zwei Abfragen pro Minute und die Sendezeit als Prozent der Zeit; ein Neustart wird ausgelassen statt als Abfall gezeichnet. **Summen** zeigt die Zähler selbst. Die Diagramme brauchen mindestens zwei gespeicherte Abfragen im Zeitraum, schalte also **Nach Zeitplan abfragen** für einen Node ein, den du verfolgen willst.

### Netzwerkscan

Sucht MeshCore-Geräte in deinem lokalen Netzwerk (WLAN oder Kabel), geprüft vom Server, nie über Funk. Gib eine oder mehrere Adressen oder Netzwerke ein, etwa `192.168.1.0/24`; Netzwerke, die die App schon kennt (die Adresse deines Funkgeräts und von Knoten mit SNMP), stehen unter dem Feld. Nur lokale Netzwerkadressen können gescannt werden, höchstens 1024 pro Scan.

**SNMP abfragen** (standardmäßig an) fragt jede Adresse nach den MeshCore-SNMP-Werten. Observer-Repeater, Room-Server und meshcomod-Companions mit eingeschaltetem SNMP antworten mit Name und Firmware. Ein Gerät mit einer anderen Community antwortet gar nicht, gib also die Community ein, die du nutzt. Lesen über SNMP ändert nichts an einem Gerät.

**App-Port abfragen** (standardmäßig aus) verbindet sich mit dem Port des Companion-Protokolls (TCP 5000) und fragt jedes Gerät, was es ist: Companion, Repeater, Room-Server oder Sensor, mit Name, Modell und Firmware. Jedes MeshCore-Gerät mit App-Zugang über WLAN antwortet, egal welche Firmware es nutzt. Ein normaler MeshCore-WLAN-Companion bedient nur eine App gleichzeitig, diese Prüfung trennt also die Handy-App oder ein anderes Programm, das ihn gerade nutzt. Das Funkgerät dieser RTFM-EV wird immer ausgelassen.

**Webconfig-Seite abfragen** (standardmäßig aus) fragt jede Adresse nach der Statusseite eines DMC-Observer-Repeaters oder Room-Servers (HTTP-Port 80). Sie antwortet nur, solange die Webconfig-Seite auf dem Knoten läuft (gestartet mit `start webconfig`), auch bei ausgeschaltetem SNMP. Die Statusseite braucht keine Anmeldung und es wird nichts geändert; andere Webserver in deinem Netzwerk werden nicht aufgeführt. Ein so gefundener Knoten wird über den Anfang seines öffentlichen Schlüssels seinem Kontakt zugeordnet, und **Webconfig öffnen** öffnet seine Seite in einem neuen Tab.

Jedes gefundene Gerät steht mit Adresse, der Antwortstelle und Firmware in der Liste. Ein Gerät, das zu einem deiner Kontakte passt (über den öffentlichen Schlüssel oder einen Namen, den nur ein Kontakt hat), verlinkt auf diesen Kontakt, und **SNMP einrichten** speichert die gefundene Adresse beim Kontakt, mit ausgeschalteter Abfrage nach Zeitplan; die eingegebene Community wird mitgespeichert. Andere SNMP-Geräte wie Drucker oder Router bleiben verborgen, bis du **Andere Geräte zeigen** ankreuzt. Die letzten Ergebnisse bleiben bis zum nächsten Scan oder einem Neustart des Servers.

### Wardrive

Nur vorhanden, wenn das Wardrive-Plugin an ist (`MESHCORE_WARDRIVE=true`). Eine Seite mit den Tabs **Karte**, **Berichte** und **Fahrer**.

**Karte**: die Abdeckungskarte, nach map.mesh-hunter.eu, über alles, was die Wardrive-Fahrer gespeichert haben. Wähle in den Filtern **Hex** (Zellen nach dem stärksten Signal darin gefärbt), **Punkte** oder **Auto**, und Zoom, **Norden oben** und **3D-Ansicht** mit den Schaltflächen oben rechts, wie auf der Knotenkarte. Wähle oben Fahrer, einen Absender (die Zielauswahl) und einen Zeitraum (Schnellauswahl oder Von/Bis; **Festen Link kopieren** legt ihn fest); die Filter grenzen nach Pakettyp, Absender-ID und Pfad ein, und **Alle** hebt diese Einschränkungen auf. Tippe auf einen Empfang für alles, was dazu gespeichert ist, mit **Diesen Absender orten** und **Diese ID ignorieren**; tippe auf eine Zelle für ihr bestes Signal. **Empfänge** zeigt die neuesten 200, in beide Richtungen mit der Karte verbunden. **Node-Positionen** (die Nadel) zeigt, wo Nodes nach eigener Angabe stehen, gegenüber dem, wo sie gehört wurden, und in der dritten Stufe die Reichweite jedes Repeaters; tippe auf einen Repeater, um seine Reichweite zu behalten und den Rest zu dimmen. **Orten** schätzt, von wo ein Absender sendet, mit einer Heatmap und dem lautesten Empfang. **Exportieren** erstellt eine Karte Gehörte Repeater der Ansicht. **Jetzt unterwegs** listet die Fahrer, deren Seite in den letzten 10 Minuten hochgeladen hat; der Zielknopf fliegt dorthin. **Ansehen als** zeigt genau, was ein Fahrer oder die Mitglieder einer Gruppe zusammen sehen würden. Die Einstellungen der Karte stehen in der Adresse, ein Link öffnet also dieselbe Karte. Kanäle, Broker und die RSSI-Kalibrierung sind unter **Einstellungen > Wardrive**.

**Berichte**: zeigt die Fahrten aller Fahrer (eine Fahrt läuft von Fahrt starten bis Fahrt beenden auf der Wardrive-Seite; eine Pause von mehr als 10 Minuten beginnt eine neue). Benenne eine Fahrt um, gib ihr Notizen, teile sie bei einer Uhrzeit, führe Fahrten eines Funkgeräts zusammen oder lösche eine (sie verschwindet aus RTFM-EV; die Collectors behalten, was sie bekommen haben). Grenze die Liste nach Benutzer, Gruppe, Funkgerät und Zeitraum ein, hake Fahrten an, und der Bericht darunter umfasst diese (oder, ohne Haken, alles, was die Filter zeigen): was gefahren wurde, wie gut das Gebiet abgedeckt ist (Sechseckzellen, wähle 720 bis 40 m), wo die Abdeckung schwach ist oder fehlt (die Zellen, auf die man bei einer Bitte um einen Node zeigt), und welche Nodes wo und wie gut gehört werden. Erstelle eine Teilkarte (Fahrt, Abdeckung, Schwachstellen; mit **Kartenausschnitt wählen** legst du die Ansicht fest, auf der sie gezeichnet wird) oder exportiere die Empfänge, die Zellen, die Kartendaten (GeoJSON) oder die Spuren (GPX); eine Datei aus einem gekürzten Bericht hat `-truncated` im Namen. Ein anderer Filter hebt die Haken auf. Fahrer haben dasselbe auf der Seite, in den Tabs Fahrten und Berichte, für das, was ihre Sichtbarkeit zeigt.

**Fahrer**: jeder Fahrer mit dem, was er sehen darf (eigene Daten, seine Gruppen oder alle), Deaktiviert, Löschen, seine Funkgeräte und Gruppen, wann er sich zuletzt angemeldet hat, **Passwort setzen** (RTFM-EV verschickt keine Mails, also ist dies das Zurücksetzen; seine Sitzungen enden), **Karte ansehen als** er, und das Protokoll der Anmeldungen, Kontoänderungen und Fahrtbearbeitungen.

### Flotte

Das Geräteregister: eine Zeile pro Gerät, das du verwaltest, mit dem, was nur du darüber weißt. Das sind deine eigene Bezeichnung, die Seriennummer der Organisation, die Hardware-Seriennummer, Modell, Rolle, WLAN- und Bluetooth-MAC-Adresse, wem es zugewiesen ist, der Standort, ein Status und Notizen. Der Status ist **Auf Lager**, **Im Einsatz**, **Wartung**, **Verloren**, **Gestohlen** oder **Außer Betrieb**. Nichts auf dieser Seite nutzt das Funkgerät.

Ein Gerät kann den öffentlichen Schlüssel eines Nodes tragen. Hat ein Kontakt diesen Schlüssel, zeigt die Zeile den Namen des Nodes und wann er zuletzt gesehen wurde, und die Seite des Geräts zeigt unter **Im Mesh** seinen Typ und seine Position. Diese Werte kommen vom Kontakt und werden nicht kopiert, sie sind also immer aktuell. Der Schlüssel ist optional: Du kannst ein Gerät erfassen, das noch im Karton liegt, oder den Schlüssel eines Nodes eintragen, der noch nicht gehört wurde.

**Gerät hinzufügen** öffnet ein leeres Formular. Ein Gerät braucht mindestens eine Bezeichnung, eine Seriennummer der Organisation oder einen öffentlichen Schlüssel. **Meine eigenen Nodes hinzufügen** erscheint, wenn Nodes, deren Besitzer dieses Funkgerät ist, noch nicht im Register stehen, und legt sie als **Im Einsatz** an. Auf einer Kontaktseite macht **Zur Flotte hinzufügen** dasselbe für diesen einen Node, und **Flotteneintrag öffnen** öffnet sein Gerät. Die Suche durchsucht jedes Feld, die Statusliste grenzt die Tabelle ein, und eine Spaltenüberschrift sortiert sie. **CSV exportieren** und **JSON exportieren** speichern die angezeigten Zeilen.

Auf der Seite eines Geräts speichert **Speichern** nur, was du geändert hast. **Gerät löschen** verlangt einen zweiten Klick; es entfernt das Gerät und lässt den Kontakt unberührt. Auch das Löschen eines Kontakts entfernt sein Gerät nicht. Mit mehr als einem Funkgerät hat jedes Funkgerät sein eigenes Register.

**Protokoll.** Jedes Gerät hat ein Protokoll. Wähle die Art des Eintrags (Wartung, Ausfall, Platzierung, Inhaber, Firmware oder Notiz), den Zeitpunkt, was passiert ist, und optional wer es getan hat und Details, dann **Eintrag hinzufügen**. Das Protokoll zeigt den neuesten Eintrag zuerst; der Schalter **Neueste zuerst / Älteste zuerst** darüber kehrt das um. Wenn du einen neuen Status oder einen neuen Namen unter **Zugewiesen an** speicherst, schreibt die App diese Änderung selbst ins Protokoll, mit altem und neuem Wert. Die Liste zeigt das Datum der letzten Wartung.

**Was der Node gemeldet hat.** Für ein Gerät mit öffentlichem Schlüssel zeigt **Im Mesh** auch Akkuspannung und Temperatur der neuesten gespeicherten Telemetrie und die Firmware-Version, die der Node zuletzt gemeldet hat, mit der Herkunft: der Besitzer-Bereich des Repeaters, eine SNMP-Abfrage oder das verbundene Funkgerät selbst. Die Seite fragt nie einen Node danach. Ein Node zeigt keinen Akku, solange er nicht auf einer der Listen der verfolgten Telemetrie steht, und keine Firmware, solange sein Besitzer-Bereich nicht abgerufen wurde und SNMP nicht eingerichtet ist.

**Braucht Aufmerksamkeit.** Ein Warnzeichen in der Liste markiert ein Gerät, das verloren oder gestohlen ist, und ein Gerät im Einsatz, dessen Node länger als das Limit nicht gesehen wurde, dessen Akku unter dem Limit liegt oder das eine andere Firmware meldet als die **Soll-Firmware**. Hake **Braucht Aufmerksamkeit** an, um nur diese zu sehen. Die beiden Limits stehen unter **Aufmerksamkeitsregeln** (zu Beginn 48 Stunden und 3,5 Volt). Für ein verlorenes oder gestohlenes Gerät listet die Geräteseite die zuletzt bekannten Positionen des Nodes auf.

**Schlüsseltresor.** Diesen Teil gibt es nur, wenn der Server mit eingeschaltetem Tresor gestartet wurde (siehe das erweiterte README); sonst siehst du ihn nicht. Er speichert private Schlüssel und Passwörter deiner Geräte, verschlüsselt. Beim ersten Mal legst du eine Passphrase fest: Sie lässt sich nicht wiederherstellen, ohne sie sind die gespeicherten Geheimnisse also verloren. Danach entsperrst du damit, und der Tresor sperrt sich nach 15 Minuten ohne Nutzung und bei einem Neustart des Servers wieder. Auf der Seite eines Geräts speicherst du ein Geheimnis mit Art, Bezeichnung und Wert. Die Liste zeigt nur Art, Bezeichnung und Datum. **Anzeigen** zeigt einen Wert und **Verbergen** nimmt ihn wieder vom Bildschirm; jedes Anzeigen wird im Audit-Protokoll festgehalten. Ein Gerät, das noch Geheimnisse hat, kann nicht gelöscht werden. Unter **Schlüsseltresor** auf der Flottenseite kannst du den Tresor sperren, die Passphrase ändern, alle Geheimnisse in eine Datei **Exportieren**, die mit einer eigenen Passphrase verschlüsselt ist, eine solche Datei **Importieren** und das Audit-Protokoll lesen. Nutze den Tresor nur über HTTPS: Die Seite warnt, wenn das nicht der Fall ist.

**Schlüssel erzeugen.** Für ein Gerät ohne öffentlichen Schlüssel bietet der Tresor-Bereich ein neues Schlüsselpaar an. Du kannst die ersten Hex-Zeichen vorgeben, die du möchtest (höchstens vier), und wählen, dass die ersten zwei Bytes oder das erste Byte von keinem bekannten Node genutzt werden. Der private Schlüssel kommt in den Tresor, der öffentliche auf das Gerät im Register. Es wird nichts an ein Funkgerät gesendet: Um den Schlüssel auf ein Gerät zu bringen, zeigst du ihn an und gibst ihn dort selbst ein.

**Konfigurationen.** Die Seite eines Geräts bewahrt die Konfigurationsdateien dieses Geräts auf. **Importieren** nimmt die Datei, die die Dutch MeshCore Toolbox auf der Seite USB config für einen Repeater oder Room-Server speichert, oder die Konfigurationsdatei aus **Einstellungen > Radio** für einen Companion. Wähle, ob sie zeigt, was das Gerät hatte (**Vom Gerät gelesen**) oder was es haben soll (**Gewünscht**), und trage bei Bedarf die Rolle, die Firmware-Version und eine Bezeichnung ein. Die App wählt anhand der Datei ein Profil (Standard-Firmware, DMC-Repeater, DMC-Observer oder Companion); du kannst es korrigieren. Jeder Import ist ein neuer Eintrag, die Liste ist also zugleich der Verlauf. Ein Repeater oder Room Server an einem USB-Kabel kann hier auch gelesen und eingestellt werden: siehe **USB-Kabel** unten.

Eine gespeicherte Konfiguration enthält nie ein Geheimnis. Der private Schlüssel, Passwörter, Tokens und Schlüssel in einer Datei werden beim Import herausgenommen. Ist der Schlüsseltresor entsperrt, kommen sie in den Tresor, und die Konfiguration zeigt an ihrer Stelle **Geheimnis, im Tresor**. Ist der Tresor ausgeschaltet oder gesperrt, werden sie nicht aufbewahrt, und die Seite sagt dir, wie viele weggelassen wurden: entsperre den Tresor und importiere die Datei erneut, um sie aufzubewahren. Hat das Gerät einen öffentlichen Schlüssel und gehört der private Schlüssel in der Datei zu einem anderen, wird die Datei abgelehnt.

**Ansehen** zeigt eine Konfiguration nach Abschnitten. **Vergleichen** listet auf, was von einer anderen Konfiguration desselben Geräts abweicht; Geheimnisse werden anhand ihres Tresoreintrags verglichen und nie angezeigt. **Exportieren** speichert die Datei wieder ohne ihre Geheimnisse, unter dem Namen, den die Toolbox verwendet. **Mit Geheimnissen exportieren** gibt es, solange der Tresor entsperrt ist; es verlangt einen zweiten Klick und wird im Protokoll festgehalten. Diese Datei enthält die Geheimnisse im Klartext. Das Löschen einer Konfiguration lässt ihre Geheimnisse im Tresor. Das Löschen eines Geräts entfernt auch seine Konfigurationen.

**Was der Node gemeldet hat.** Eine geöffnete Konfiguration zeigt auch, wo sie von dem abweicht, was der Node zuletzt gemeldet hat. Die App schaut auf das, was sie für den Node mit dem öffentlichen Schlüssel des Geräts bereits gespeichert hat: die Repeater-Bereiche, die du dafür geöffnet hast (**Node-Info**, **Radioeinstellungen**, **Advert-Intervalle**, **Besitzerinfo**, **Regionen**), und seine SNMP-Abfragen. Verglichen werden der Name, die Position, die Funkwerte, die Sendeleistung, der Airtime-Faktor, Repeat, Flood Max, die Advert-Intervalle, die Besitzerinfo und die Heimatregion. Jeder Unterschied steht dort mit dem Bereich, aus dem er stammt, und wann das gespeichert wurde. Einstellungen ohne gespeicherten Wert werden genannt, damit du siehst, welchen Bereich du öffnen musst. Der Node wird hier nichts gefragt, ein gespeicherter Wert kann also älter sein als die aktuelle Einstellung des Nodes. Die Datei eines Companions und ein Gerät ohne öffentlichen Schlüssel haben nichts zum Vergleichen.

**Konfigurationsvorlagen.** **Als Vorlage speichern** bei einer geöffneten Konfiguration erstellt daraus eine Vorlage ohne den Namen, die Position und die Geheimnisse. **Konfigurationsvorlagen** auf der Seite Flotte listet sie auf. Eine Vorlage hat ein Dokument (JSON) und Variablen. Schreibe `{{name}}` in das Dokument, wo eine Variable stehen soll; `{{asset.label}}`, `{{asset.org_serial}}` und `{{asset.site_name}}` gibt es immer. Eine Variable ist Text, eine Zahl oder Ja oder Nein und kann einen Standardwert haben. Eine Vorlage enthält nie ein Geheimnis: lass einen solchen Schlüssel leer oder schreibe `{"$secret": null}`. Zurück auf der Seite eines Geräts fragt **Aus einer Vorlage erstellen** nach den Variablen und speichert das Ergebnis als Konfiguration **Gewünscht**.

**USB-Kabel.** Am Ende des Blocks Konfigurationen öffnet **Gerät verbinden** einen Repeater oder Room Server, der per USB an diesen PC angeschlossen ist. Dafür braucht es Chrome oder Edge und die App als `http://localhost:8000` auf diesem PC geöffnet (oder über HTTPS); schließe die Toolbox oder jedes andere Programm, das den Port nutzt. **Gerät lesen** zeigt Name, Rolle, Firmware, Board und öffentlichen Schlüssel und ob es dieses Gerät aus dem Register ist. **Als Momentaufnahme speichern** bewahrt die Einstellungen als Konfiguration auf, mit den Geheimnissen im Tresor wie bei einer importierten Datei. Ein Gerät ohne öffentlichen Schlüssel kann den des angeschlossenen Geräts bekommen, wenn du das ankreuzt. Um eine Konfiguration anzuwenden, wähle sie und drücke **Gerät lesen und die Änderungen zeigen**: die App liest das Gerät erneut und listet jede Abweichung, jeden Befehl in Reihenfolge und was sie auslässt und warum. Den privaten Schlüssel schreiben und das Funkmodul ändern (Frequenz, Bandbreite, SF, CR) brauchen jeweils ein eigenes Häkchen, das jedes Mal aus ist. Es wird nichts gesendet, bevor du ankreuzt, dass du die Befehle geprüft hast, und **Senden** drückst. Die Befehle gehen einzeln, jede Einstellung wird zurückgelesen, und das Anwenden stoppt bei der ersten Antwort, die nicht stimmt. Das Ergebnis kommt ins Protokoll des Geräts. Die App sendet nie `erase` oder `reboot` und ändert den Regionsbaum nicht; starte das Gerät selbst neu, wenn eine Einstellung das braucht. Nichts davon geht über das Funkgerät dieser App. Probiere es zuerst an einem Ersatzgerät, nicht an dem Funkgerät, auf dem die App läuft.

**Gerät in Betrieb nehmen.** Auf der Seite Flotte führt **Gerät in Betrieb nehmen** einen Repeater oder Room Server am USB-Kabel in einem Ablauf durch all das. Nach **Gerät lesen** findet es das Gerät im Register mit demselben öffentlichen Schlüssel oder bietet an, eines mit Name, Rolle und Board des angeschlossenen Geräts anzulegen. Ein neues Gerät kann seinen eigenen Schlüssel behalten oder einen neuen Schlüssel bekommen, der im Schlüsseltresor erzeugt wird (der Tresor muss entsperrt sein). Danach: die aktuellen Einstellungen als Momentaufnahme "vorher" speichern (nicht bei einem neuen Schlüssel, denn sie gehören zum alten Schlüssel), eine Vorlage wählen und ihre Variablen ausfüllen, die gewünschte Konfiguration mit derselben Übersicht, denselben Häkchen und derselben Bestätigung wie oben anwenden, **Gerät erneut lesen und vergleichen**, das Ergebnis speichern, und **Abschließen** setzt den Status (im Einsatz oder auf Lager) und schreibt einen Eintrag ins Protokoll. Setze bei einem neuen Schlüssel beim Anwenden **Auch den privaten Schlüssel schreiben**; das angeschlossene Gerät ist erst nach einem Neustart das neue Gerät, vergleiche also nach dem Neustart erneut.

**Webconfig (LAN).** Ein DMC Observer kann auch über seine Webconfig in deinem LAN gelesen und eingestellt werden, unter **Webconfig (LAN)** am Ende des Blocks Konfigurationen. Speichere zuerst das Admin-Passwort des Knotens im Schlüsseltresor (Art **Admin-Passwort**) und lass den Tresor entsperrt. Gib die LAN-Adresse des Knotens ein. Läuft die Webconfig nicht, sendet **Webconfig starten (über Funk)** diesen einen Befehl über Funk an den Knoten, erst nach einem zweiten Klick; melde dich zuerst auf seiner Repeater-Seite an. Auf einem Observer ohne WLAN-Einstellungen öffnet das stattdessen seinen Einrichtungs-Zugangspunkt, der keine Anmeldung hat. **Über das LAN lesen** zeigt den Knoten und kann speichern, was die Webconfig zeigt, als Momentaufnahme; das ist keine vollständige Sicherung, weil die Webconfig manche Einstellungen verbirgt. Das Anwenden funktioniert wie über das Kabel: zuerst jede Änderung und jeder Befehl, eine Bestätigung, dann ein Befehl nach dem anderen, jeder zurückgelesen. Der private Schlüssel und das Gastpasswort werden nie über das LAN gesetzt. **Webconfig stoppen**, wenn du fertig bist: im LAN läuft sie, bis sie gestoppt wird. Die Webconfig nutzt einfaches HTTP, das Admin-Passwort geht also unverschlüsselt durch dein LAN.

### Pakete

Eine Seite mit drei Tabs: **Live-Feed**, **Verlauf** und **Analysieren**. Der offene Tab steht in der Adresse (`#packets`, `#packets/history`, `#packets/analyze`); die alten Links `#raw`, `#packet-history` und `#analyze` öffnen ihren Tab. Ein Tabwechsel behält die Live-Pakete: Der Feed zeigt dieselbe Liste, wenn du zurückkommst.

### Live-Feed

Eine Live-Liste aller Pakete, die das Funkgerät empfängt. Mit **Filter** (Pakettyp und Pfadbreite), Pause und Fortsetzen, automatischem Scrollen, älteste oder neueste zuerst, **Wiederholungen nach Inhalt gruppieren**, einem Hex-Filter, **Statistiken anzeigen** und einem optionalen Ton pro Paket (Geiger, Sonar oder Wassertropfen). Klicke auf ein Paket für eine Aufschlüsselung Byte für Byte. Jedes Paket zeigt Datum und Uhrzeit. Unter **Filter** blendet **Fehlerhafte ausblenden** Kanalnachrichten aus zufälligen Zeichen oder von einem Absender mit nie gestellter Uhr aus; deine Wahl wird in diesem Browser gemerkt.

Mit einem OpenHop-Funkgerät zeigt ein Paket auch die Richtlinienregel, die darüber entscheidet, zum Beispiel **Drop-Regel** gefolgt vom Namen der Regel, in Rot bei einem Drop. RTFM-EV ermittelt das anhand einer Kopie der Richtlinie des Knotens, es ist also ein Hinweis: Der Knoten selbst entscheidet, und eine auf dem Knoten geänderte Regel kann eine Minute auf sich warten lassen. Die Regel wird mit dem Paket gespeichert, die Zeile ist also auch nach dem Neuladen und im Tab Verlauf noch da. Unter **Filter** lässt **Nur Pakete, über die eine Richtlinienregel entschied** alles andere weg.

### Verlauf

Dieselbe Art Liste über alles, was in der Datenbank gespeichert ist. Wähle 1, 3, 6, 12 oder 24 Stunden oder einen Datumsbereich und blättere mit **Ältere laden** zurück. Filtere nach Payload-Typ, Hop-Breite oder Hex und suche nach Nachrichtentext, Absender oder Kanal. Wähle Zeilen aus und nutze **CSV exportieren**.

**pcapng exportieren** speichert die ausgewählten Zeilen als Capture-Datei für [Wireshark](https://www.wireshark.org/), lesbar mit dem MeshCore-Dissector aus der Community ([aaronb/wireshark-meshcore](https://github.com/aaronb/wireshark-meshcore); installiere ihn so, wie das Projekt es beschreibt). Jedes gespeicherte Paket ist ein Frame, ein mehrfach gehörtes Paket steht also einmal in der Datei. Jedes Frame beginnt mit einem 6 Byte langen Funk-Header mit dem SNR; ein Paket ohne gespeicherten SNR bekommt 0. Die Pakete stehen in der Reihenfolge, in der sie gespeichert wurden, das älteste zuerst, egal wie die Liste sortiert ist. RTFM-EV speichert Zeiten in ganzen Sekunden, daher zeigen Pakete aus derselben Sekunde in Wireshark dieselbe Zeit und behalten diese Reihenfolge. Die Datei nutzt den Linktyp 147 (DLT_USER0), den der Dissector vorerst verwendet: Sobald MeshCore einen offiziellen Linktyp hat, müssen jetzt erstellte Dateien eventuell neu exportiert werden. Wie die CSV enthält die Datei die rohen Pakete, auch Adverts und verschlüsselte Nachrichten. Es wird nichts über das Funkgerät gesendet.

Mit einem OpenHop-Funkgerät zeigen Pakete, die seit dem Update empfangen wurden, mit dem dies kam, auch die Richtlinienregel, die darüber entschied, wie im Live-Feed. Die Suche findet ein Paket über den Namen dieser Regel, unter **Filter** gibt es **Nur Pakete, über die eine Richtlinienregel entschied**, und die CSV hat eine Spalte für die Aktion und eine für die Regel. Ein mehrfach gehörtes Paket wird einmal gespeichert, mit der Regel des ersten Empfangs. Wie weit der Verlauf zurückreicht, hängt von deinen Einstellungen zur Datenaufbewahrung ab.

### Analysieren

Füge ein Rohpaket als Hex ein, um es Byte für Byte entschlüsselt zu sehen.

### Wer hat das gehört

Jede Paketaufschlüsselung (aus jedem Tab von Pakete oder aus einer Nachricht) hat einen Abschnitt **Wer hat das gehört**. Er zeigt den Paket-Hash, der für jede weitergeleitete Kopie eines Pakets gleich ist, und einen Link zur Seite des Pakets auf jeder Analyzer-Seite, die du mit einer Paketadresse eingerichtet hast (Einstellungen > Daten und Speicher).

**Fragen** sendet diesen Hash an den Analyzer, der als **Analyzer für Routenprüfungen und Paketabfragen** eingestellt ist (Einstellungen > Daten und Speicher > Externe Analyzer; standardmäßig meshcore-analyzer.eu), und listet die Observer dort auf, die das Paket empfangen haben, mit Region, Zeit, RSSI und SNR. So vergleichst du deinen eigenen Empfang mit dem Rest des Netzes. Es wird nichts gesendet, bis du die Schaltfläche drückst, und der Analyzer erhält den Hash, nicht das Paket. Er kennt nur, was seine eigenen Observer gehört haben; eine leere Antwort heißt also nicht, dass niemand das Paket gehört hat.

### Mesh-Visualisierung

Ein 3D-Graph des Mesh, aufgebaut aus Live-Paketen. Knoten sind Kugeln, Pakete sind animierte Bögen. Mit den Bedienelementen legst du fest, welche Knoten angezeigt werden und wie sich der Graph bewegt, und **Löschen & zurücksetzen** beginnt von vorn.

### Trace

Baue eine Schleife aus Repeatern und verfolge sie zurück zu deinem Funkgerät. Suche Repeater nach Name oder Schlüssel und füge sie in der Reihenfolge hinzu, in der sie durchlaufen werden sollen, oder füge einen eigenen Hop als Präfix mit 1, 2 oder 4 Bytes hinzu. Wähle dann **Trace senden**. Die Ergebnisse zeigen das SNR pro Hop und eine kleine Karte. Dabei wird über Funk gesendet.

Der Reiter **Antennentest** vergleicht Antennen an deinem Funkgerät. Gib den Namen der Antenne ein, wähle die Nodes (Repeater und Room-Server, die dein Funkgerät direkt gehört hat, sind schon angehakt) und wähle **Test starten**. Jeder Node bekommt ein paar direkte Traces, einen nach dem anderen. Für jeden Trace notiert RTFM-EV, wie gut der Node dich gehört hat (TX) und wie gut du die Antwort gehört hast (RX); keine Antwort zählt als verpasst. Der fertige Lauf wird mit einem Bericht gespeichert: Nodes mit Antwort, Antwortquote, durchschnittliche TX- und RX-SNR und eine Tabelle pro Node. Tausche die Antenne, starte erneut mit denselben Nodes und hake dann zwei oder mehr gespeicherte Läufe an, um sie nebeneinander zu vergleichen. Dabei wird über Funk gesendet, und wenn du die Trace-Seite verlässt, stoppt ein laufender Test.

### Nachrichtensuche

Volltextsuche in Direkt- und Kanalnachrichten. Mit `user:` oder `channel:` grenzt du die Ergebnisse ein (Namen mit Leerzeichen in Anführungszeichen setzen). `region:` filtert nach der Region, mit der eine Nachricht gesendet wurde: ein Regionsname, `region:none` für Nachrichten ohne Region oder `region:unknown` für eine Region, die diese App nicht benennen kann. Ergebnisse stehen neueste zuerst; der Schalter **Neueste zuerst / Älteste zuerst** neben dem Suchfeld kehrt das um, auch für Ergebnisse nach der ersten Seite. **Sortieren nach** kann die Ergebnisse auch nach **Unterhaltung** oder **Absender** ordnen (A bis Z oder Z bis A). Klicke auf ein Ergebnis, um zu dieser Nachricht zu springen.

### Erwähnungen

Jede gespeicherte Nachricht, die dich als `@[Name deines Funkgeräts]` erwähnt, in Kanälen und DMs, standardmäßig neueste zuerst. Der Schalter **Neueste zuerst / Älteste zuerst** oben kehrt das um, und **Weitere Ergebnisse laden** geht in der gewählten Reihenfolge weiter. **Sortieren nach** kann auch nach **Unterhaltung** oder **Absender** ordnen (A bis Z oder Z bis A). Die Wahlen werden pro Liste in diesem Browser gespeichert. Was der Chat ausblendet, fehlt auch hier (blockierte Absender, Bots wenn ausgeblendet, ausgeblendete Hop-Breiten und SFs, fehlerhafte und Spam-Nachrichten wenn ausgeblendet). Klicke auf eine Erwähnung, um dorthin zu springen; **Weitere Ergebnisse laden** geht weiter zurück, die Aktualisieren-Schaltfläche liest die Liste neu.

### Lesezeichen

Jede Nachricht mit Lesezeichen, standardmäßig neuestes Lesezeichen zuerst. Der Schalter **Neueste zuerst / Älteste zuerst** oben kehrt das um, auch in der Ansicht **Nur mit Lesezeichen** eines Chats (jeweils mit eigener Wahl, in diesem Browser gespeichert). **Sortieren nach** wählt **Lesezeichen gesetzt** (wann du es gesetzt hast), **Nachrichtenzeit**, **Unterhaltung** oder **Absender**; die letzten beiden laufen von A bis Z oder Z bis A. Setze ein Lesezeichen mit der Lesezeichen-Schaltfläche, wenn du über eine Nachricht fährst; danach zeigt sie ein Lesezeichen-Symbol und über die Notiz-Schaltfläche kannst du eine kurze Notiz hinzufügen (bis zu 500 Zeichen). Hier klickst du auf ein Lesezeichen, um dorthin zu springen, änderst die Notiz, entfernst das Lesezeichen oder lädst alle Lesezeichen als **Markdown** oder **CSV** herunter. In einem Chat zeigt **Nur Lesezeichen** im Filtermenü die Lesezeichen dieses Chats, auch weit zurückliegende. Die Datenaufbewahrung löscht nie eine Nachricht mit Lesezeichen; löschst du die Nachricht selbst, verschwindet auch ihr Lesezeichen. Es wird nichts über Funk gesendet.

### Channel Registry (Kanalregister)

Ein lokaler Katalog bekannter Kanäle. Es ist eine Nachschlageliste, nicht die Liste der Kanäle, die die App beobachtet. Du kannst Einträge hinzufügen, bearbeiten, filtern, importieren und exportieren, von einer externen Liste synchronisieren und mit **Zu Kanälen hinzufügen** einen Kanal beobachten. Private Einträge werden nie exportiert. In einem Kanal öffnet das Register-Symbol in der Kopfzeile (oder **Im Kanalregister bearbeiten** im Kanal-Infobereich) den Eintrag dieses Kanals direkt im Bearbeitungsmodus; fehlt er, wird er zuerst hinzugefügt.

**Aus Katalog** öffnet den Community-Kanalkatalog ([meshcore-channels](https://github.com/marcelverdult/meshcore-channels), CC0-1.0, gemeinfrei). Wähle ein Land (nur Länder mit Kanälen stehen in der Liste), suche nach Name oder Beschreibung, kreuze die gewünschten Kanäle an und wähle **Zum Register hinzufügen**. Die Liste zeigt 100 Kanäle auf einmal; **Mehr anzeigen** lädt die nächsten 100. Kanäle, die schon im Register oder in der Kanalliste sind, sind markiert. **Zu Register und Kanälen hinzufügen** fügt sie auch den Kanälen der App hinzu, wie **Zu Kanälen hinzufügen**: Hashtag-Kanäle bekommen den aus dem Namen abgeleiteten Schlüssel, Kanäle mit eigenem Schlüssel (markiert mit **eigener Schlüssel**) den Schlüssel aus dem Katalog. Über Funk wird nichts gesendet. Der Server lädt den Katalog höchstens einmal pro Stunde von GitHub.

**Quelle** wechselt zur **MCCL-Masterliste** ([MCCL](https://github.com/Elektr0Vodka/MCCL), die Liste hinter **Bekannte Kanäle (MCCL)** im Kanalfinder). Sie hat keine Länder oder Beschreibungen, also wählst du kein Land und die Registereinträge bekommen kein Land. Ein Hashtag-Kanal in MCCL, dessen Schlüssel nicht aus dem Namen abgeleitet ist, wird ausgelassen: das Register speichert nur Namen und die App würde einen anderen Schlüssel verwenden.

### Kanalfinder

**Kanalfinder anzeigen** öffnet einen Bereich, der versucht, die Namen von Kanälen zu finden, für die du keinen Schlüssel hast, mit Wortlisten und Brute Force auf deiner GPU. Unter **Wortlisten** wählst du, welche Listen verwendet werden, in jeder Kombination: Englisch, Niederländisch, **Bekannte Kanäle (MCCL)** (eine kurze Liste mit Kanalnamen, die im Netz gesehen wurden, standardmäßig an) und selbst hochgeladene Listen. Am schnellsten geht es mit WebGPU (zum Beispiel Chrome oder Edge ab Version 113, und HTTPS, wenn du nicht auf `localhost` arbeitest); ohne WebGPU sucht er mit CPU-Workern, was viel langsamer ist. Gefundene Kanäle können gespeicherte Pakete entschlüsseln.

**Leistung** (eingeklappt, bis du es öffnest) legt fest, wie der Finder deinen Computer nutzt. Die Einstellungen werden in diesem Browser gespeichert und gelten für die nächste Suche:

- **GPU**: **Automatisch** (der Standard) nutzt die GPU, wenn der Browser WebGPU hat, sonst CPU-Worker. **Aus (nur CPU)** nutzt immer CPU-Worker.
- **GPU-Intensität**: wie lange jeder GPU-Durchlauf dauern darf. **Leicht** (0,25 s) hält den Bildschirm flüssig, **Normal** (1 s) ist der Standard, **Turbo** (10 s, der frühere Turbo-Modus) ist am schnellsten, kann den Computer aber ruckeln lassen. Eine Änderung gilt ab dem nächsten Paket, auch während der Suche.
- **CPU-Worker**: wie viele Hintergrund-Threads auf der CPU suchen. **Automatisch** nutzt einen weniger als die logischen Kerne, die dein Browser meldet. Nur genutzt, wenn der Finder auf der CPU läuft.
- **Auf Standard zurücksetzen** stellt alle drei zurück. GPU und CPU-Worker sind gesperrt, solange der Finder sucht. Während der Suche zeigt die Fortschrittszeile, worauf er läuft, und die Schlüssel pro Sekunde.

**Aus Chat lernen** erstellt Wortlisten aus den Wörtern, die im Kanal-Chat verwendet werden. Es liest nur gespeicherte Nachrichten: keine Direktnachrichten, keine eigenen, und über Funk wird nichts gesendet. Ein Wort bleibt, wenn es ein Hashtag-Kanalname sein kann (Kleinbuchstaben `a-z`, `0-9` und `-`, 2 bis 30 Zeichen; Buchstaben mit Akzent werden umgewandelt, `zürich` wird `zurich`) und noch in keiner deiner hochgeladenen oder gelernten Wortlisten steht.

- **Live lernen** (standardmäßig aus) lernt aus dem Chat, während er eingeht. Wähle, was mit einem neuen Wort passiert: **zur Prüfung zurückhalten** oder **direkt zur Wortliste hinzufügen**. Wörter landen in der gewählten Liste oder in einer neuen Liste **From chat**. **Nie aus diesen Kanälen lernen** beginnt mit `#coredrive` und `#wardrive`; füge eigene hinzu.
- **Prüfen** zeigt zurückgehaltene Wörter mit der Zahl der Nachrichten, in denen sie vorkamen. Wähle Wörter und füge sie einer Liste hinzu, oder lehne sie ab, damit sie nicht wieder angeboten werden.
- **Gespeicherten Chat durchsuchen** liest die letzten 24 Stunden, 7 Tage, 30 Tage oder den gesamten gespeicherten Chat einmal und listet neue Wörter zur Auswahl. Nichts wird gespeichert, bis du Wörter hinzufügst.
- **#Kanal-Erwähnungen** zählt jeden `#Namen`, der im Kanal-Chat genannt wird (standardmäßig an, auch früher gespeicherter Chat), zeigt, welche Kanäle du schon hast und welche noch nicht gefunden sind, und die letzte Nachricht beim Darüberfahren. **Erwähnte #Kanäle** unter **Wortlisten** gibt diese Namen an die Suche.

**Wortlisten** zeigt jede Liste, die die Suche verwenden kann, mit der Zahl ihrer Wörter: schalte jede an oder aus (oder **Alle an** / **Alle aus**), schiebe sie nach oben oder unten (Listen werden von oben nach unten probiert, der erste Treffer zählt), sieh ihre Wörter an, durchsuche und lade sie herunter, oder lade alle verwendeten Wörter herunter. Eigene Listen (hochgeladen oder aus Aus Chat lernen) kannst du bearbeiten: Wörter hinzufügen, angehakte Wörter entfernen oder die Liste löschen.

**Suchmethoden** legt fest, wie jedes Paket durchsucht wird, getrennt für **Live**-Pakete (die eingehen, während die Suche offen ist) und **gespeicherte** Pakete (aus einer Verlaufssuche): **Wortlisten** an oder aus, Wortpaare und **Namen raten** (jeder Name der gewählten Mindest- bis Höchstlänge; jedes weitere Zeichen dauert etwa 37-mal länger). **Gefundene Nachricht darf so viele Tage älter sein als das Paket** (Standard 30) hält falsche Schlüssel ab, die zufällig alt wirkenden Text ergeben. Mit Namen raten aus überspringt **Fehlgeschlagene bei n+1 erneut versuchen** diese Pakete.

**Verlaufssuche** durchsucht Gruppennachrichten, die schon in der Datenbank liegen, aber nicht entschlüsselt werden konnten, damit früher genutzte Kanäle gefunden werden. Wähle, wie weit zurück (Standard alles Gespeicherte), wie viele pro Kanal-Hash und Runde (das erste Byte eines Kanalschlüssels; Standard 8, neueste zuerst, aktivste Hashes zuerst) und wie viele pro Runde höchstens (Standard 2048, eine Runde über alle 256 Hashes), dann **Verlaufssuche starten** und **Kanäle finden**. Hat die Suche eine Runde abgearbeitet, nimmt die nächste Runde die nächsten neuesten noch nicht probierten Nachrichten, bis jede gespeicherte Nachricht im Zeitraum probiert wurde; **Verlaufssuche stoppen** beendet sie und nimmt die wartenden aus der Warteschlange. Live-Pakete gehen vor. Pakete von Kanälen, die du schon hast, sind entschlüsselt und kommen nicht wieder, daher wird ein zweiter Kanal mit demselben Hash nicht übersehen. Ein gefundener Kanal entschlüsselt seine anderen gespeicherten Nachrichten, wenn **Historische Pakete entschlüsseln, wenn Schlüssel gefunden wird** an ist, und die Warteschlange überspringt so entschlüsselte gespeicherte Pakete. Es werden nur gespeicherte Pakete gelesen; über Funk wird nichts gesendet.

**Abdocken** öffnet die Suche in einem eigenen Fenster, damit sie weitersucht, wenn du die Seite wechselst, neu lädst oder den Haupt-Tab schließt. Die Suche im Haupt-Tab zeigt dann, dass das Fenster offen ist, und sucht selbst nicht; **Fenster zeigen** holt es nach vorn. Das Fenster macht keine Töne und keine Benachrichtigungen. Browser bremsen verborgene Fenster, halte das Suchfenster daher sichtbar (nicht minimiert), um die volle Geschwindigkeit zu bekommen.

**Wörter ausblenden, die die Suche schon kennt** lässt auch die englische und niederländische Liste weg, die im Browser liegen. Das Live-Lernen kann diese nicht prüfen, daher können mit **direkt zur Wortliste hinzufügen** auch gewöhnliche Wörter in die Liste kommen.

### Wissensdatenbank

Deine eigene Liste nützlicher Links, nach Kategorie gruppiert. **Link hinzufügen** legt einen neuen an; das X entfernt einen Link aus der Wissensdatenbank, lässt ihn aber unter Einstellungen > Info und Links > Links und externe Werkzeuge > Links stehen. Dort nimmt das Buch-Symbol bei jedem Link (eingebaut oder eigen) ihn in die Wissensdatenbank auf oder entfernt ihn.

### Benutzerhandbuch

Diese Seite. Öffne sie unter Werkzeuge oder über die Adresse `#manual`. Sie folgt der Sprache der Oberfläche. Klicke auf eine Überschrift im Inhaltsverzeichnis, um zu diesem Kapitel zu springen.

<!-- id: settings -->

## Einstellungen

Öffne die Einstellungen mit der Schaltfläche in der oberen Leiste. Die Abschnitte sind nach Aufgaben geordnet; auf dem Telefon klappt jeder Abschnitt an Ort und Stelle auf.

- **Einstellungen durchsuchen** (oben) findet eine Einstellung nach Name oder Beschreibung, in der Sprache, die du benutzt, über alle Abschnitte. Wähle einen Treffer, um seinen Abschnitt an dieser Einstellung zu öffnen.
- Ein Etikett bei jeder Gruppe sagt, wo sie gespeichert wird: **Dieser Browser** (nur dieser Browser), **Server** (jeder Browser, der die App öffnet) oder **Funkgerät** (das verbundene Funkgerät).
- Neben dem Suchfeld zeigt **Speichern...**, **Gespeichert** oder **Speichern fehlgeschlagen** den Stand von Änderungen, die sich selbst speichern. Schaltflächen wie **Radiokonfiguration speichern** speichern weiterhin ihre eigene Karte.
- Wer einen Abschnitt mit noch nicht gespeicherten Änderungen verlässt (jedes Einstellungsformular mit eigener Speichern-Schaltfläche, das geändert, aber nicht gespeichert wurde), wird zuerst gefragt: **Weiter bearbeiten** oder **Änderungen verwerfen**.
- Alte Links zu den früheren Abschnitten (`#settings/local`, `#settings/radio-app`, `#settings/fanout`, `#settings/database`, `#settings/handy-info`) funktionieren weiter und öffnen den Abschnitt, in dem dieser Inhalt jetzt steht.

### Radio

- **Identität:** Funkgerätename, privater Schlüssel (nur schreiben) und dein `meshcore://`-Kontaktlink.
- **Funkparameter:** Voreinstellung, Frequenz, Bandbreite, Spreading Factor, Coding Rate, Sendeleistung und Pfad-Hash-Modus (1, 2 oder 3 Bytes pro Hop, wenn die Firmware es unterstützt).
- **Standort**, Telemetrie-Freigabe und **Werbung & Erkennung** (Advert-Intervall und Schaltflächen zum Senden eines Adverts).
- **Nachrichten:** zusätzliche ACKs, **Unbeantwortete Kanalnachrichten automatisch erneut senden** und der Standard-Flood-Scope.
- Bekannte Regionen zum Dekodieren von Paketen mit Regions-Scope, einschließlich **Niederländische Bereiche laden**.
- **Aus dem Community-Katalog** (unter Bekannte Regionen) öffnet den Community-Regionskatalog ([meshcore-regions](https://github.com/marcelverdult/meshcore-regions), CC0-1.0, gemeinfrei). Wähle ein Land, suche nach Code oder Name, klappe Zweige des Baums auf und kreuze die gewünschten Codes an, dann **Zu bekannten Regionen hinzufügen**. Der Code (zum Beispiel `nl-nh-ams`) ist der Regionsname, der in die Liste kommt; der Text daneben ist nur eine Bezeichnung. Codes, die schon in der Liste stehen, sind mit **Bekannt** markiert, und nichts wird entfernt. Der Katalog enthält jeden Code, den jemand eingetragen hat, viele werden also nicht auf Sendung genutzt. Einen Code hinzuzufügen, den niemand nutzt, schadet nicht: Kein Paket passt darauf. Über das Funkgerät wird nichts gesendet. Der Server lädt den Katalog höchstens einmal pro Stunde von GitHub.
- **Max. Kontakte auf dem Funkgerät**, **Konfiguration exportieren** und **Importieren und neu starten**.
- **Erwähnungsticker anzeigen** und **Erwaehnte Kanaele automatisch zum Register hinzufuegen**.
- Auf Meshcomod-Firmware (DMC-EV) ein Bereich **Meshcomod (DMC-EV)** mit CAD- und GPS-Einstellungen. Builds mit dem Empfangsfilter erhalten eine Karte **Companion-Empfangsfilter**: Filtereinstellungen, Absender- und Textregeln, blockierte Pfadpräfixe, Zähler ausgeblendeter Nachrichten mit Verlaufsdiagramm und eine Sicherung pro Funkgerät, die sich nach dem Flashen zurückspielen lässt. Es läuft auf dem Funkgerät und sendet nie.
- meshcomod zeigt außerdem einen Kontakt **Meshcomod**. Der Chat damit ist die eigene Befehlszeile deines Funkgeräts: Was du dort sendest (`help`, `status`, `wifi scan`, `wifi status`, `tcp on`/`off`, `ble on`/`off`, `ota check` und mehr), läuft auf dem Funkgerät und geht nie über LoRa hinaus, und das Funkgerät antwortet im selben Chat. Knöpfe über dem Chat setzen einen häufigen Befehl ins Nachrichtenfeld. Befehle, die das Funkgerät neu starten oder die App von ihm trennen können (`reboot`, `bootloader`, `ota update`, `wifi off`, `wifi clear`, `tcp off`, `ble off`), fragen vorher nach. Die Befehlszeile unter **Einstellungen > Radio** und unter **Mein Knoten** nimmt diese Befehle auch an: Sie schickt sie an den Meshcomod-Kontakt und zeigt die Antwort, die auch in diesem Chat erscheint. Der Chat geht nicht an MQTT, Home Assistant oder andere Integrationen und löst keine Benachrichtigungen aus; Trace, Pfadsuche, Telemetrie und die Berechtigungsschalter sind für diesen Kontakt ausgeblendet.
- Ohne verbundenes Funkgerät bleiben die Blöcke **Nachrichten**, **Werbung & Erkennung** und die OpenHop-Verbindung sichtbar, aber deaktiviert, mit dem Hinweis, dass sie ein verbundenes Funkgerät brauchen. Die Blöcke, die das Funkgerät selbst auslesen, fehlen, bis eines verbunden ist.

### Verbindung

- **Verbindung:** Erneut verbinden und **Trennen**, das die automatische Wiederverbindung pausiert, damit ein anderes Gerät das Funkgerät nutzen kann. Hast du Loadouts, bietet Trennen an, vorher eines zu laden.
- **Funkgeräte:** jedes Funkgerät, das mit dieser Installation verbunden war, mit erster und letzter Verbindungszeit, auch wenn kein Funkgerät verbunden ist. Das zuletzt verbundene ist mit **Aktuell** markiert. Ein Funkgerät mit **Antwort nötig** kannst du hier beantworten (siehe Funkgerät wechseln). Bei einem ersetzten Funkgerät kannst du ändern, was das neuere übernimmt, oder **Ersetzungsverknüpfung entfernen**. Jedes Funkgerät hat eine eigene Notiz (**Notiz speichern**). Jedes Funkgerät außer dem aktuellen lässt sich mit **Funkgerät entfernen** entfernen. Du musst das bestätigen und kannst ankreuzen, dass auch der Verlauf von Akku, Grundrauschen und Sendezeit dieses Funkgeräts gelöscht wird. Ohne Häkchen bleibt der Verlauf ohne Funkgerät erhalten und erscheint auf Mein Knoten unter "Vor der Funkgeräte-Erfassung". Kontakte, Nachrichten und Pakete bleiben unverändert.

**Weiterleitung zur Anmeldung** (dieser Browser) ist für eine Instanz hinter einem Reverse Proxy, der die Anmeldung übernimmt: Ist die Sitzung abgelaufen, wechselt die App zu der eingetragenen Adresse oder lädt die Seite neu, wenn das Feld leer ist.

### Host-Repeater

RTFM-EV kann jedes empfangene Paket so beurteilen, wie ein Repeater es tun würde. Der **Schattenmodus** zählt, was weitergeleitet oder verworfen würde, und leitet nie etwas weiter. Regionsfilter, ein Sendezeitbudget, Timing und Richtlinienregeln sind einstellbar, mit Live-Statistiken. Live-Wiederholen (scharfer Modus) braucht die Servereinstellung `MESHCORE_HOST_REPEATER_ENABLED=true`, unterstützte Firmware, ein zulässiges Frequenzband und eine ausdrückliche Bestätigung. **Entschärfen (Notaus)** stoppt es, und nach einem Neustart ist er immer entschärft. Stelle sicher, dass du an deinem Standort einen Repeater betreiben darfst. **Regions-Gating** schließt die äußeren Regionen, solange das Funkgerät mehr als die Schwelle (standardmäßig 5%) der letzten Minute sendet, und öffnet sie einzeln wieder, sobald es ruhiger wird. Der **DMC-Paketfilter** folgt der DMC-Repeater-Firmware: Hop- und Ratenlimits, ein Mindest-SNR, blockierte Kanäle und Pfad-Präfixe, Absender- und Textregeln, ein Advert-Fenster pro Node, ein maximales Nachrichtenalter und ein **Probelauf**-Schalter, der nur zählt. Absender- und Textregeln können Muster wie `kauf|verkauf` oder `Bot[0-9]{2}` verwenden; über den Regeln steht eine kurze Erklärung, und ein fehlerhaftes Muster wird beim Speichern abgelehnt. Die Regeln lesen Public und die **Beobachteten Kanäle**: einen `#`-Kanal über seinen Namen, einen privaten Kanal über seinen Schlüssel. Der Schlüssel wird auf dem Server gespeichert und nicht mehr angezeigt. **Ausnahmen** lassen einen Absender an den Regeln vorbei, auf einem Kanal oder auf allen. Die optionale **Nachbarabfrage** sendet: alle 12-336 Stunden ein Zero-Hop-Discover und eine Regionsanfrage an jeden benachbarten Repeater.

**Filtervorlagen**, oben im Paketfilter, sind fertige Einstellungen gegen den Spam, der 2026 im niederländischen Mesh zu sehen war: drei für eine Spam-Art, vier für eine Art von Ort. Wähle eine, um zu lesen, was sie ändert und wie viel gewöhnlichen Verkehr sie auch stoppt. **Diese Vorlage verwenden** füllt nur das Formular aus, im Probelauf, sofern du den Haken nicht entfernst; erst **Speichern** aktiviert sie. Eine Vorlage ersetzt den ganzen Filter außer deinen beobachteten Kanälen, Ausnahmen und der Umgehung für Kontakte. **Vorlage rückgängig machen** trägt den Filter von davor wieder ein, auch nach dem Speichern, im selben Browser. **Eine Vorlagendatei laden** nimmt eine Datei aus der Dutch-MeshCore-Toolbox und nennt die Einstellungen, die sie überspringen musste.

### OpenHop

Nur sichtbar, wenn der verbundene Knoten ein OpenHop-Knoten ist. Lege Adresse und Token der OpenHop-API fest und verwalte dann Konfiguration, System, Updates, Richtlinien und Plugins. Aktionen mit echten Auswirkungen fragen nach einer Bestätigung.

### Nachrichten und Chat

**Chat-Anzeige** (dieser Browser): letzte Unterhaltung erneut öffnen, Fokus auf das Nachrichtenfeld, reiche Inhalte, Hop-Breite bei Pfaden, Chat-Formatierung, Zitate bei Antworten, das SMAZ-Symbol, geteilte Nachrichten und Kartenvorschauen von Standorten. **Chat-Erkennung** (Server): anklickbare Links, Link-Vorschauen (der Server ruft die verlinkte Seite ab), Erkennung öffentlicher Schlüssel und von Koordinaten. **Beim Tippen ersetzen** (dieser Browser), sowie der Modellanbieter für **Übersetzen** und Zusammenfassungen ungelesener Nachrichten (Server).

**Zusammenfassungen ungelesener Kanalnachrichten** (Server, standardmäßig aus) lässt ein Sprachmodell eine kurze Zusammenfassung schreiben, wenn du einen Kanal mit ungelesenen Nachrichten öffnest. **Modellanbieter** ist Ollama auf deinem eigenen Server, eine OpenAI-kompatible API (OpenAI, OpenRouter oder dein eigenes LM Studio, vLLM oder llama.cpp) oder die Anthropic API.

- Bei einem gehosteten Anbieter verlassen die ungelesenen Nachrichten jedes Kanals, den du öffnest, und die Nachrichten, die du übersetzt, diesen Computer, mit Absender- und Kanalnamen, und jede Anfrage kann Geld kosten.
- Es wird nichts gesendet, bis Adresse und Modell eingetragen sind und der Schalter an ist. Ein anderer Anbieter schaltet es wieder aus und entfernt den gespeicherten Schlüssel.
- **API-Schlüssel** liegt auf dem Server und wird nie wieder angezeigt; ein Datenbank-Backup enthält ihn. Eine Adresse auf einem anderen Server entfernt ihn. **Schlüssel entfernen** löscht ihn.

### Benachrichtigungen und Ton

**Ton pro Ereignis** (unten), **Notrufe**, **Node watch** (Web Push ein oder aus, und ein Link zur Seite Beobachtung mit den beobachteten Knoten und letzten Meldungen), Benachrichtigungen für neue Knoten (dieser Browser) und **Web-Push-Benachrichtigungen** mit den Geräten, die sie empfangen.

**Ton pro Ereignis** hat je eine Zeile für **Direktnachricht**, **Erwähnung**, **Kanalnachricht**, **Raumbeitrag**, **Batterie schwach** und **Paket-Tick**: einen Schalter, einen Ton und **Testen**. Lautstärke und eigener Ton gelten für alle. Die Einstellungen liegen auf dem Server.

- Eine Nachricht erzeugt höchstens einen Ton, und keinen für die Unterhaltung, die du gerade ansiehst, für blockierte Absender, für Nachrichten, die deine Filter ausblenden, oder für eine Unterhaltung mit stummgeschaltetem Ton (die Glocke in der Chat-Kopfzeile).
- **Erwähnung** (in einem Kanal oder Raum): **Immer, auch in stummen Kanälen**, **Ein** oder **Wie eine Kanalnachricht** (dann entscheidet die Zeile für Kanal bzw. Raum). Ist der Schalter aus, bleibt eine Erwähnung stumm.
- **Batterie schwach** ertönt einmal, wenn dein eigenes Funkgerät unter die Warnschwelle fällt (20%, sofern unter **Desktop-Buddy** nicht geändert), und erst wieder nach einer Erholung, oder wenn **Node watch** für einen beobachteten Knoten eine Batteriemeldung auslöst.
- **Paket-Tick** ertönt höchstens viermal pro Sekunde und schweigt, solange der Ton des Live-Feeds oder die Klanglandschaft läuft.
- Ein Browser spielt erst Ton, nachdem du einmal auf der Seite geklickt oder getippt hast.

### Kontakte und Kanäle

**Verfolgte Repeater-Telemetrie** und **Verfolgte Kontakt-Telemetrie**, **Kontaktverwaltung** (neue Knotentypen blockieren; Sperrliste, Massenlöschen und Namenssuche sind auf der Seite Kontaktübersicht, mit einem Link von hier), **Loadouts** und **Teilbekannte Knoten synchronisieren**, das Knoten, die du nur über ein Präfix kennst, mit dem Knotenverzeichnis des Analyzers abgleicht. Du prüfst jeden Treffer, bevor er als umkehrbare weiche Verknüpfung gespeichert wird. Telemetrie wird einmal pro Stunde erfasst, zur **Minute der Stunde**, die du unter Verfolgte Repeater-Telemetrie einstellst. **Automatisch** leitet eine Minute aus dem Schlüssel deines Funkgeräts ab; gib Knoten, die nah beieinander stehen, unterschiedliche Minuten, damit ihre Anfragen nicht gleichzeitig gesendet werden.

### Schutz

Der Schalter für **Spam Guard** und **Spam im Chat ausblenden**, der Link zu den **Botlisten**, **Nach Namensmuster ausblenden** und **Fehlerhaft: Uhr des Absenders geht vor**. Alles wird auf dem Server gespeichert.

**Persona-Namen hinzufügen**, unter Nach Namensmuster ausblenden, setzt die sechs Namensfamilien aus dem Spam von 2026 in die Liste. Speichere die Muster und setze den Haken bei **Nachrichten von passenden Namen ausblenden**, um sie zu nutzen; **Persona-Namen entfernen** nimmt sie wieder heraus. Das blendet Nachrichten nur für dich aus: Weitergeleitet werden sie trotzdem.

### Botlisten

Eine Botliste nennt bekannte Bots: einen exakten Absendernamen, dazu optional einen öffentlichen Schlüssel und eine Notiz. Die Listen stehen im Tab **Botlisten** der Spam-Guard-Seite (Tools). Sie funktionieren ohne Spam Guard: Bei ausgeschaltetem Spam Guard öffnet **Einstellungen > Schutz > Botlisten > Botlisten öffnen** die Seite mit nur diesem Tab.

- **Aktiviere** eine Liste, und ihre Absender bekommen im Chat eine **Bot**-Markierung. Ein Name muss exakt stimmen, Großschreibung eingeschlossen; wer denselben Namen benutzt, wird also ebenfalls markiert. **Nie ein Bot** nimmt einen Namen aus, egal auf welcher Liste er steht.
- **Bots ausblenden** (dort oder im Filtermenü des Chats) blendet gelistete Absender im Chat aus und hält sie aus Ungelesen-Zählern, Erwähnungen und Benachrichtigungen heraus. Die Suche zeigt sie weiterhin.
- **Neue Liste** legt eine eigene Liste an, und **Namen** öffnet sie zum Bearbeiten. Im Chat bieten die Aktionen einer Nachricht **Zur Botliste hinzufügen** und, für einen gelisteten Namen, **Kein Bot**.
- **Exportieren** schreibt eine Liste in eine Datei. **Datei importieren** speichert eine solche Datei als neue eigene Liste, deaktiviert, damit du sie lesen kannst, bevor du sie aktivierst.
- **URL abonnieren** nimmt die `https`-Adresse einer Listendatei. Die Liste wird erst angezeigt, dann schreibgeschützt und deaktiviert gespeichert und einmal am Tag aktualisiert; **Jetzt aktualisieren** macht das sofort. Der Host der Liste sieht bei jeder Aktualisierung deine Internetadresse. Schlägt eine Aktualisierung fehl, bleiben die vorhandenen Namen erhalten, und der Grund wird angezeigt.
- Eine Liste wird mit RTFM-EV ausgeliefert. Sie ist schreibgeschützt und aus, bis du sie aktivierst.
- **Weiterleitung blockieren** (pro Liste, standardmäßig aus) sorgt dafür, dass dein Repeater Kanalnachrichten der Namen dieser Liste nicht mehr weiterleitet. Es läuft über Spam Guard: nur im Modus **Schützen**, auf den geschützten Kanälen, und auf Sendung nur, solange der Host-Repeater scharf ist oder die Regeln auf dem OpenHop-Node liegen. Die Zeile unter dem Schalter sagt **Aktiv auf N Kanälen** oder worauf gewartet wird.
- Namen, die eine Aktualisierung zu einem Abonnement hinzufügt, werden im Chat sofort markiert, aber dein Repeater leitet sie erst dann nicht mehr weiter, wenn du sie bestätigt hast. Die Liste zeigt dann **N neue Namen zu prüfen**, mit **Bestätigen**, **Alle bestätigen** und **Kein Bot**. Wer Weiterleitung blockieren für ein Abonnement einschaltet, sieht zuerst dessen Namen.

Weiterleitung blockieren hält nur deinen eigenen Repeater auf: Andere Repeater leiten die Nachricht weiterhin weiter, und sie kommt weiterhin bei deinem Node an. Es gilt nur für Kanalnachrichten, denn ein Repeater kann nicht sehen, wer eine Direktnachricht geschickt hat. Wer unter einem gelisteten Namen schreibt, wird ebenfalls aufgehalten.

### Karte und Standort

Die Startansicht der Karte, **Manuelle Standorte** (aus: Der manuelle Standort eines Kontakts wird nur verwendet, solange der Node keinen sendet; ein: Er geht immer vor dem gesendeten, auf der Karte und bei Entfernungen, Verbindungen, Reichweite und TAK Stream; der gesendete Standort bleibt gespeichert, und dein Funkgerät, Companion-Apps, Wardrive und MCP verwenden ihn weiterhin), die Höhenquelle für Sichtlinien, der **Karten-Kachel-Cache** (siehe Sicherung, Wiederherstellung und Datenaufbewahrung), das Antennenregister, **Entfernungseinheiten** und **Koordinatenformat** (dieser Browser) und die **Externe Analyzer-Knotenebene**.

### Darstellung und Barrierefreiheit

Sprache, Farbthema (einschließlich vier CRT-Phosphor-Themen) und CRT-Bildschirmeffekte, der **Desktop-Assistent** (nachdem du das Design Windows 95 benutzt hast), **Winter**, Branding (App-Name und Symbol, von allen Geräten geteilt), ein lokales Label, **Datums- und Zeitformat**, die Statusleiste (Akkuanzeige, Statuspunkt), relative Schriftgröße und **Barrierefreiheit** (ein Farbenblind-Modus und eine Leseschrift für Legasthenie, über jedem Theme).

### Integrationen

**MQTT und Automatisierung** (siehe Integrationen), die **MeshCore-TEAM-Bake**, der Status von **TAK-Stream** und der **Companion-Brücke**, und der SNMP-Agent.

**SNMP-Agent** (standardmäßig aus) lässt ein Monitoring-System wie LibreNMS oder Zabbix diesen Node per SNMP abfragen, mit den 22 Werten der ersten Observer-Firmware-Version. Stelle den UDP-Port und eine eigene Community ein; veröffentliche in Docker auch den Port. Der Agent ist nur lesend und nutzt das Funkgerät nie.

### Daten und Speicher

Datenbankübersicht, Speicherbereinigung, **Datenaufbewahrung**, Sicherung und Wiederherstellung sowie Synchronisationsadressen für das Kanalregister, die Wortliste des Kanalfinders und externe Analyzer, darunter den Analyzer für Routenprüfungen und Paketabfragen.

### Info und Links

Version, Links zum Changelog und zum Melden von Fehlern, eine Update-Prüfung und **Debug-Support-Snapshot öffnen**.

**Links und externe Werkzeuge** (früher Praktische Infos): **Einrichten** listet externe Knoten-Analyzer und Synchronisationsquellen auf. Die Namensauflösung über einen Analyzer sendet pro Abfrage nur einen öffentlichen Schlüssel, und nur, wenn du auf eine Schaltfläche drückst. **Links** enthält nützliche Nachschlageseiten; mit dem Buch-Symbol bei einem Link erscheint er unter Werkzeuge > Wissensdatenbank.

<!-- id: integrations -->

## Integrationen

Öffne **Einstellungen > Integrationen** und wähle **Integration hinzufügen**. Arten:

- **Privates MQTT:** Nachrichten an deinen eigenen Broker weiterleiten, roh und/oder entschlüsselt. Entschlüsselte Nachrichten gehen im Klartext hinaus, nutze also einen Broker, dem du vertraust.
- **Community MQTT/meshcoretomqtt:** ein Feed roher Pakete für Community-Aggregatoren, sodass dein Funkgerät als Beobachter dienen kann. Regionale Voreinstellungen sind eingebaut. Unter **Pakete veröffentlichen** kannst du die Payload-Typen anhaken, die gesendet werden (nichts angehakt sendet alle). Pakete, die empfangen werden, während der Broker nicht erreichbar ist, werden behalten (bis zur eingestellten Anzahl, standardmäßig 500) und mit ihrer Empfangszeit gesendet, sobald die Verbindung zurück ist. **Ablehnungen des Brokers anzeigen** liest das Fehler-Topic deines Knotens, für Broker, die eines veröffentlichen.
- **Home Assistant MQTT Discovery:** Geräte und Entitäten erscheinen automatisch in Home Assistant: ein Gerät für das lokale Funkgerät, ein Nachrichtenereignis, Telemetriesensoren für verfolgte Repeater und GPS-Tracker für ausgewählte Kontakte. Repeater müssen erst für Telemetrie verfolgt werden, bevor sie in der Auswahl erscheinen.
- **Webhook:** entschlüsselte Nachrichten an eine URL, optional signiert.
- **Apprise:** leitet Nachrichten an Discord, Telegram, E-Mail und viele weitere Dienste weiter. Unter dem Nachrichtenumfang beschränkt **Nur Kanalnachrichten, die mich erwähnen** die Kanalmeldungen auf Nachrichten mit `@[Name deines Funkgeräts]`; Direktnachrichten sind davon nicht betroffen. Eine fehlgeschlagene URL wird einzeln erneut versucht, und eine URL, die Apprise ablehnt oder nicht beliefern kann, erscheint als Fehler bei der Integration.
- **Amazon SQS:** rohe oder entschlüsselte Pakete an eine Warteschlange.
- **Karten-Upload:** lädt gehörte Repeater und Room-Server zu map.meshcore.io oder einem kompatiblen Endpunkt hoch, mit Probelauf und optionalem Geofence.
- **Observer-Abfragewerte:** nur Empfang. Liest die signierte Repeater-Telemetrie, die DMC-Observer-Poll-Firmware über MQTT veröffentlicht, prüft jede Signatur und fügt die Werte dem Telemetrieverlauf des Repeaters hinzu. Über das Funkgerät wird nichts gesendet.

Jede Integration hat einen **Nachrichtenumfang**: alle Nachrichten, keine, nur die aufgeführten Kanäle und Kontakte oder alle außer den aufgeführten.

<!-- id: backup-retention -->

## Sicherung, Wiederherstellung und Datenaufbewahrung

Alle Daten liegen in einer SQLite-Datenbank (standardmäßig `data/meshcore.db`). Verwaltet wird sie unter **Einstellungen > Daten und Speicher**.

### Sicherung

- **Sicherung herunterladen** speichert einen konsistenten Schnappschuss in deinem Browser, auch während die App läuft.
- **Sicherungen auch in einem Serverpfad speichern** schreibt denselben Schnappschuss in einen Ordner auf dem Server. **Jetzt auf Server sichern** tut das sofort.
- **Automatisch in den Serverpfad sichern** erstellt alle N Stunden eine Sicherung und behält die neuesten N Dateien. Nur automatische Sicherungen werden rotiert.

### Wiederherstellung

Wähle eine Datei oder drücke **Wiederherstellen** neben einer Datei unter **Sicherungen auf dem Server**. Die Datei wird geprüft und bereitgestellt, und nichts ändert sich, bis du den Server neu startest. Bis dahin verwirft **Wiederherstellung abbrechen** sie. Beim nächsten Start wird die aktuelle Datenbank als Pre-Restore-Datei gesichert und die Sicherung eingesetzt. Zum Rückgängigmachen stellst du die Pre-Restore-Datei auf dieselbe Weise wieder her. Eine Wiederherstellung ersetzt alles, was nach dem Erstellen der Sicherung aufgezeichnet wurde.

### Datenaufbewahrung

**Datenaufbewahrung** legt fest, wie viele Tage jede Art von Verlauf behalten wird; `0` behält ihn für immer. Das betrifft Rohpakete, Nachrichten, Adverts, Telemetrie, Verbindungs- und Relaydaten, Geräteverlauf, Rauschpegel, Akku, Sendezeit und Advert-Pfade.

- Die Bereinigung läuft etwa eine Minute nach dem Start und danach nach Zeitplan. **Jetzt bereinigen** startet sie sofort.
- Ein niedrigerer Wert löscht ältere Daten beim nächsten Lauf. Ein höherer Wert holt gelöschte Daten nicht zurück.
- Wird eine Nachricht bereinigt, verschwindet auch ihr Rohpaket.
- **Alles behalten (Analyzer)** setzt jede Grenze auf 0. **Standardwerte wiederherstellen** stellt die Standardgrenzen wieder her.

### Kartenkachel-Cache und Loadouts

- **Kartenkachel-Cache** (Einstellungen > Karte und Standort, standardmäßig aus) lässt den Server angesehene Kartenkacheln zwischenspeichern, sodass diese Gebiete offline funktionieren. Esri-Kacheln werden nie zwischengespeichert.
- **Loadouts** (Kontakte und Kanäle) sind benannte Gruppen von Kanälen und Kontakten. **Aufs Funkgerät laden** fügt nur hinzu, entfernt nie etwas und meldet das Ergebnis pro Eintrag. Es wird nichts gesendet. Die App ordnet das Funkgerät bei der nächsten Wiederverbindung oder vollständigen Synchronisierung neu, lade ein Loadout also direkt bevor du trennst.

<!-- id: troubleshooting -->

## Fehlerbehebung

**Die Seite ist leer oder veraltet nach einem Update.** Der Server liefert das gebaute Frontend aus. Baue das Frontend nach dem Update neu und lade die Seite neu.

**Nachrichten bleiben auf dem Funkgerät und erscheinen nie.** Starte den Server mit `MESHCORE_ENABLE_MESSAGE_POLL_FALLBACK=true`, das das Funkgerät alle 10 Sekunden abfragt.

**"Einige Nachrichten fehlen möglicherweise" nach einer Neuverbindung.** Solange RTFM-EV nicht verbunden ist, behält das Funkgerät nur wenige Nachrichten (16 auf den meisten Boards) und verwirft die ältesten Kanalnachrichten zuerst. Die Warnung erscheint, wenn die Warteschlange des Funkgeräts beim Verbinden voll war, sodass Kanalnachrichten aus dieser Zeit verloren sein können. Bleib verbunden, um das zu vermeiden.

**Warnung, dass die automatische DM-Bestätigung eventuell nicht für alle Kontakte funktioniert.** Die Kontakttabelle des Funkgeräts ist voll oder konnte nicht gelesen werden. Senden und Empfangen funktionieren weiterhin. Senke **Max. Kontakte auf dem Funkgerät**, oder leere die Kontakttabelle des Funkgeräts mit einem anderen MeshCore-Client und starte neu.

**MQTT verbindet sich unter Windows nicht.** Starte den Server mit `--loop none`.

**Der Kanalfinder meldet, dass WebGPU nicht verfügbar ist.** Er sucht dann mit CPU-Workern, was viel langsamer ist. Für die GPU nutze Chrome oder Edge ab Version 113, über HTTPS, sofern du nicht auf `localhost` arbeitest.

**Web Push funktioniert nicht.** Push braucht HTTPS. Setze für iOS und Safari `MESHCORE_VAPID_SUBJECT` auf eine echte `mailto:`-Adresse.

**Eine Nachricht zeigt Fehlgeschlagen.** Nach allen Versuchen kam keine Bestätigung. Nutze **Erneut versuchen**, um eine neue Kopie zu senden.

**Einen Fehler melden.** Starte den Server mit `MESHCORE_LOG_LEVEL=DEBUG` und nutze **Debug-Support-Snapshot öffnen** unter Einstellungen > Info und Links. Logs können Kanalnamen oder Schlüssel enthalten (nie deinen privaten Schlüssel), prüfe also, was du teilst.
