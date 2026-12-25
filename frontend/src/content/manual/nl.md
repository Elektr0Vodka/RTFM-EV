<!-- id: overview -->

## Overzicht

RTFM-EV is een webinterface voor MeshCore-meshradio's. Een kleine server maakt verbinding met je companion-radio (via Serial, TCP of BLE) en je gebruikt hem vanuit elke browser in je netwerk. Het is een fork van RemoteTerm: alles wat RemoteTerm als live terminal voor een radio doet blijft behouden, en er komt een langer geheugen bij. De serverdatabase is de bron van waarheid, dus een radio die verbonden blijft bouwt een lokale geschiedenis van de mesh op die je kunt doorbladeren en analyseren.

Wat je ermee kunt:

- Directe berichten en kanaalberichten versturen en ontvangen, met reacties, antwoorden, emoji en het delen van locaties.
- Meer contacten en kanalen bijhouden dan de radio kan opslaan. Pakketten worden op de server ontsleuteld, dus de limieten van de radio gelden niet voor wat je kunt volgen.
- Repeaters en roomservers beheren vanuit een dashboard.
- De mesh verkennen met een kaart, een pakketvisualisatie, gezondheids- en trendoverzichten en een doorzoekbare pakketgeschiedenis.
- Gegevens doorsturen naar MQTT, Home Assistant, webhooks en meer.

Twee dingen om vooraf te weten:

- **De app beheert je radio.** Zodra een radio verbonden is, worden de contacten en kanalen in de app geïmporteerd en bepaalt de app welke contacten op de radio geladen blijven. Daardoor past de app minder goed als je vaak van radio wisselt en elke radio zijn eigen toestand wilt laten houden. Alleen de geschiedenis van batterij, ruisvloer en zendtijd wordt per radio bewaard (zie Van radio wisselen).
- **Gebruik de app alleen op een vertrouwd netwerk.** Er zijn geen gebruikersaccounts. Iedereen die de pagina kan bereiken, kan hem gebruiken. De optionele HTTP Basic-authenticatie is slechts een grove drempel en hoort altijd samen te gaan met HTTPS.

<!-- id: getting-started -->

## Aan de slag

### Je radio verbinden

De server maakt verbinding met één radio via precies één verbindingstype. Dat kies je met omgevingsvariabelen bij het starten van de server:

- **Serieel (USB):** `MESHCORE_SERIAL_PORT`. `MESHCORE_SERIAL_BAUDRATE` is standaard 115200.
- **TCP:** `MESHCORE_TCP_HOST` en `MESHCORE_TCP_PORT` (standaard 5000).
- **BLE:** `MESHCORE_BLE_ADDRESS` en `MESHCORE_BLE_PIN` (de pincode is verplicht bij BLE: 1 tot 6 cijfers).

Stel je geen van deze in, dan zoekt de server zelf naar een radio op de seriële poorten. Stel je meer dan één verbindingstype in, dan weigert de server te starten.

Open de app op `http://localhost:8000` (of het adres en de poort waarop de server draait). De bovenbalk laat zien of de radio verbonden is.

Let op:

- Gebruik je een MQTT-integratie op Windows, start de server dan met `--loop none`, anders mislukken MQTT-verbindingen.
- Web Push en de kanaalzoeker hebben HTTPS nodig wanneer je niet op `localhost` werkt.
- Docker wordt ondersteund, maar native draaien wordt aangeraden omdat er problemen met seriële verbindingen in containers gemeld zijn.

### De eerste keer

Bij de eerste verbinding importeert de app de contacten en kanalen van de radio en begint hij elk gehoord pakket op te slaan. Berichten komen direct binnen. Contacten verschijnen zodra hun adverts gehoord worden, dus geef het op een drukke mesh een paar minuten.

Goede eerste stappen:

1. Open **Instellingen > Radio** en controleer de naam, de radioparameters en de locatie.
2. Voeg de kanalen toe die je gebruikt (zie Berichten).
3. Open **Nodekaart** en **Meshgezondheid** zodra er wat verkeer gehoord is.

### Van radio wisselen

De app onthoudt elke radio die ermee verbonden is geweest. De geschiedenis van batterij, ruisvloer en zendtijd wordt per radio opgeslagen, zodat twee radio's nooit in één grafiek door elkaar lopen. Contacten, kanalen, pakketten en berichten zijn van alle radio's samen.

Verbindt er een radio die deze installatie nog niet kent, dan vraagt een venster **Er is een andere radio verbonden**. Kies **Dit is een nieuwe radio**, of **Deze vervangt een eerdere radio** en kies de oude onder **Vervangt**. Een vervanging kan de **Geschiedenis van batterij, ruisvloer en zendtijd**, de **Eigen nodes** en de **Notitie** van de eerdere radio overnemen. Er wordt niets verplaatst of verwijderd, en je kunt het later wijzigen of ongedaan maken onder Instellingen > Verbinding > Radio’s. **Later beslissen** verbergt het venster voor deze browsersessie. De radio blijft werken terwijl je beslist.

Geschiedenis van voordat radio's werden bijgehouden, wordt automatisch aan de verbonden radio toegewezen als de app kan zien dat die van deze radio is. Anders vraagt hij het één keer, **Van wie is deze geschiedenis?**: **Ja, die hoort bij deze radio**, of **Nee, apart houden**. Aparte geschiedenis blijft op Mijn node beschikbaar als **Voor radio-registratie**.

### Meerdere radio's tegelijk

Als de server in multi-radiomodus draait, heeft elke radio een eigen werkruimte met eigen contacten, berichten, pakketten en instellingen. De kanalenlijst is gedeeld: een kanaal dat je in de ene werkruimte toevoegt of verwijdert, wordt in alle werkruimtes toegevoegd of verwijderd. De radionaam in de bovenbalk opent een lijst met de andere radio's; kies er een om te wisselen. **Radio's beheren** opent de pagina waar je radio's toevoegt, bewerkt, start, stopt en verwijdert en hun log leest. Een radio krijgt een werkruimte nadat hij één keer verbonden is geweest. Een getal naast de radionaam laat zien hoeveel ongelezen berichten er op de andere radio's wachten; het is gemarkeerd als er een direct bericht of een vermelding bij zit. Het geluid voor vermeldingen en directe berichten klinkt ook voor een andere radio, als het geluid in de instellingen van die radio aan staat. Taal en kaartweergave worden door alle radio's gedeeld. Het thema en de andere instellingen die op al je apparaten hetzelfde zijn, horen bij een radio, net als de rest van de instellingen. Deze modus staat uit, tenzij de beheerder van de server hem aanzet.

### Taal en thema

De interface is beschikbaar in het Engels, Nederlands en Duits. Wissel van taal met het taalmenu in de bovenbalk (vlag en taalcode) of onder **Instellingen > Weergave en toegankelijkheid**. De keuze wordt per browser bewaard. Het zon- of maanpictogram in de bovenbalk opent de themakiezer.

Het thema **Windows 95** heeft een **Bureaubladmaatje**: Clippy verschijnt zodra je dat thema kiest, tot je onder **Instellingen > Weergave en toegankelijkheid** (onder de themakiezer) of in het themavenster achter het zon- of maanpictogram een ander maatje (Merlin, Bonzi, F1, Genie, Genius, Links, Peedy, Rocky, Rover of een van 26 andere, zoals Mother Nature, Courtney, Earl of Santa) of **Uit** kiest. Heb je Windows 95 eenmaal gebruikt, dan is dezelfde instelling bij elk thema beschikbaar; andere thema's beginnen met **Uit**, en een maatje dat je daar kiest verschijnt bij alle thema's. Het maatje blijft in beeld terwijl je navigeert en vertelt je over nieuwe nodes, bijna lege batterijen (je radio en nodes met telemetrie van de afgelopen 24 uur, onder de drempel die je instelt; nodes op netstroom worden overgeslagen), privéberichten en @vermeldingen, een verbroken radioverbinding en beschikbare updates. Het vertelt je ook wanneer een privébericht van jou niet is bevestigd (alleen als die chat niet in beeld is), wanneer een integratie onder **Koppelingen** een minuut lang geen verbinding heeft, en wanneer een node die je via SNMP uitleest niet meer reageert. De eerste keer dat je een pagina opent, geeft het ook een korte tip. Voordat het iets zegt, speelt het een passende animatie af (een waarschuwing bij een verbroken radio, een juichje bij een nieuwe node), en als datgene waar het over gaat in beeld is (de rij van de afzender in de zijbalk, de radiostatus, de batterij-indicator of de knop Instellingen) wijst het ernaar terwijl het praat. Een maatje zonder passende animatie springt, schudt, knikt of leunt in plaats daarvan (niet als je systeem om minder beweging vraagt; dan zegt het het gewoon). Tussendoor staat het stil, knippert het of beweegt het af en toe even, en heel soms doet het een kunstje. Vraagt je systeem om minder beweging, dan beweegt het één keer nadat er iets is gebeurd en staat het daarna stil. In een tabblad waar je niet naar kijkt beweegt het helemaal niet. Klik op het tekstballonnetje om te openen waar het over gaat. Sleep het maatje om het te verplaatsen (de plek wordt per browser onthouden), dubbelklik voor een kunstje (een enkel maatje kent er geen en beweegt alleen even) en rechtsklik om het weg te sturen tot je de pagina herlaadt. Eén klik op het maatje opent een klein menu: **Wat heb ik gemist?** toont de laatste 20 regels die het zei of achterhield terwijl het stil was (klik op een regel om te openen waar die over ging), **Hulp bij deze pagina** opent deze handleiding bij het hoofdstuk voor de pagina die in beeld is, en de rest dempt het, opent de instellingen om een ander maatje te kiezen, of verbergt het tot je herlaadt. De samenvatting na een stille periode opent dezelfde lijst als je erop klikt. Escape of een klik ergens anders sluit het menu. Onder **Instellingen > Weergave en toegankelijkheid** kun je ook soorten meldingen uitzetten onder **Vertel me over** (privéberichten en vermeldingen, nieuwe nodes, radioverbinding, lege batterijen, gevolgde nodes, integraties en SNMP, updates, paginatips), het maatje **Dempen** voor 15 minuten, 1 uur of tot je herlaadt, en dagelijkse **Stille uren** instellen. Zolang het stil is, komt er niets door; daarna vertelt het in één regel wat het heeft achtergehouden (paginatips worden niet bewaard, die komen bij een later bezoek terug). Een waarschuwing voor een bijna lege batterij wordt na herladen niet herhaald. Op een donker thema krijgt een maatje met donkere randen een dunne lichte omlijning. 20 van de 26 andere (Max, Santa, Gourdy en E-Man bijvoorbeeld) bewegen hun mond terwijl een regel verschijnt; bij die figuren zaten monden, bij de rest niet. Vraagt je systeem om minder beweging, dan houden ze hem dicht. Met een CRT-thema krijgt het maatje de fosforkleur (de eigen buddy's van RTFM-EV houden hun eigen kleuren) en volgt het de CRT-schermeffecten (scanlijnen, fosforgloed, schermkromming en flikkering). De afbeeldingen van een maatje worden pas gedownload als je het kiest, en het speelt geen geluid af.

**De eigen buddy's van RTFM-EV.** Bovenaan de lijst met buddy's staan drie eigen figuren: **ElektroVodka**, **Sarkasper** en **Richard**. Het zijn kleine 3D-figuren met een terminal uit de jaren tachtig als hoofd; hun gezicht is tekst op dat scherm. Gaat een regel over iets dat op het scherm staat, dan tonen ze het aantal op hun gezicht, lopen erheen, kloppen daar op het glas en lopen terug. Ze kijken naar wat je aanklikt, wat de focus heeft of waar de muis stil ligt: ze draaien zich naar de pagina toe, kijken af en toe over hun schouder en draaien terug als ze iets te zeggen hebben. Gebeurt er een paar minuten niets, dan lopen ze de pagina af, en ze komen terug met een smoes zodra er iets gebeurt of jij terug bent. Elk heeft zijn eigen woorden voor de meest voorkomende regels, en zijn eigen tekstballon. Vraagt je systeem om minder beweging, dan staan ze stil en verandert alleen hun gezicht. **Maak je eigen buddy** onder de buddykeuze opent de karakter-editor: begin met een van de drie, verander onderdelen, kleuren, teksten en de tekstballon, en sla op. Een opgeslagen buddy staat op de server, dus elke browser van deze installatie kan hem kiezen, en met de deelcode geef je hem door. De 3D-code wordt pas gedownload als je een van hen kiest of de editor opent.

**Grootte en beweging.** Onder **Instellingen > Weergave en toegankelijkheid** maakt **Grootte** het maatje **Klein**, **Normaal** of **Groot**, en bepaalt **Beweging** hoeveel het beweegt: **Systeem volgen** (rustig als je systeem om minder beweging vraagt), **Altijd bewegen** of **Rustig**. Waar deze handleiding zegt wat een maatje doet bij minder beweging, is dat wat **Rustig** geeft. Beide gelden voor elk maatje, ook voor zelfgemaakte, en worden per browser onthouden.

### Hetzelfde op al je apparaten

Het thema, de CRT-effecten, de kaartkleur, **Winter**, de geluiden, het maatje en de markeringen op grafieken worden gedeeld door elke browser die de app opent. Verander je er een, dan volgen de andere: meteen als ze openstaan, anders de volgende keer dat ze openen. Er zijn geen gebruikersaccounts, dus dit geldt voor iedereen die deze installatie gebruikt.

- Vink **Alleen dit apparaat** aan naast een van deze instellingen om in deze browser een andere keuze te houden. Vink het uit om de gedeelde weer te volgen.
- **Instellingen > Weergave en toegankelijkheid > Hetzelfde op al je apparaten** laat zien wat deze browser voor zichzelf houdt. **Deze instellingen op al mijn apparaten gebruiken** maakt de keuzes van deze browser de gedeelde. **Hier de gedeelde instellingen volgen** laat de eigen keuzes vallen.
- Een browser die al in gebruik was voordat dit bestond, blijft eruitzien zoals hij was. Verander je daar een van deze instellingen, dan vraagt hij één keer: **Vanaf nu volgen** of **Deze browser laten zoals hij is**.
- Lettergrootte, kleurenblindmodus en leeslettertype worden nooit gedeeld, want die hangen af van het scherm dat je gebruikt. Ook de grootte en beweging van het maatje gelden per browser.

### Winter

Van 1 december tot en met 6 januari sneeuwt het in de app. Er valt sneeuw over de pagina, die blijft onder in het venster liggen (op een telefoon boven op het berichtvak), en na ongeveer een minuut komt er een sneeuwpop binnenlopen. Zet het aan of uit met **Winterpret** onder **Instellingen > Weergave en toegankelijkheid > Winter** of in het venster achter het zon- of maanpictogram. In de rest van het jaar, en als je systeem om minder beweging vraagt, staat het uit tot je het aanzet. De schakelaars en schuifregelaars zijn op al je apparaten hetzelfde; scores en gevonden onderdelen worden in deze browser bewaard. Er gaat nooit iets over de radio.

- **Sneeuwval**, **Liggende sneeuw** en **Sneeuwpop** kun je apart schakelen. Met schuifregelaars stel je de hoeveelheid in, hoe snel de sneeuw zich opbouwt, en hoe vaak de sneeuwpop praat en er iemand langskomt. **Vorst** staat eerst uit; zet je het aan, dan bedekt ijs langzaam het venster zolang er veel sneeuw ligt. Schuif de sneeuw weg en het ontdooit.
- Klik op de **schep** in de sneeuw om hem te pakken en schuif de sneeuw daarna met de muis of je vinger over de rand.
- Klik op de sneeuwpop om hem om te gooien. Veeg heen en weer over de hoop om hem weer op te bouwen, en sleep zijn hoed, neus, sjaal en armen erop. Bij **Sneeuwpop bouwen** plaats je elk onderdeel dat je hebt gevonden.
- Krijg hem een keer omver en je wint de **Sneeuwbal**: klik of tik op een lege plek om er een te gooien. Met 50 treffers op voorbijgangers win je de **Sneeuwblazer**. Staan **Voorbijgangers** aan, dan vliegt de Kerstman af en toe over en laat hij een cadeau met een nieuw onderdeel vallen.
- **Winterspel** toont de opdracht van vandaag, je scores, de **Nodejacht** (raak in 60 seconden zoveel mogelijk lopende nodes; Escape stopt de jacht) en een album met iedereen die je hebt ontmoet en gehoord.
- De knop **Wintergereedschap** halverwege de rechterrand wisselt tussen schep, sneeuwbal, sneeuwblazer en **Ongewapend** (aanraken doet dan niets met de sneeuw of de sneeuwpop). Hij vervaagt na een paar seconden; ga er met de muis heen of tik daar om hem terug te halen.
- Knoppen, links, chats, formulieren en de kaart blijven gewoon werken als het sneeuwt.

### Rondleiding

Nieuw in de app? Open de **Gebruikershandleiding** en klik op **Rondleiding starten**. Een maatje laat je dan in 12 stappen de belangrijkste onderdelen zien: het gaat naast het onderdeel staan waar het over praat en wijst ernaar, een kader markeert dat onderdeel, en in een klein venster naast het maatje staat de tekst met **Terug** en **Volgende**. Elke stap opent de pagina waar hij over gaat. De rondleiding navigeert alleen: er wordt nooit iets getypt of verstuurd.

- **Pauzeren** stopt de rondleiding en onthoudt de stap. Met **Rondleiding hervatten** in de Gebruikershandleiding, of in het menu dat opent als je op je maatje klikt, ga je daar verder. **Beëindigen** stopt de rondleiding; je kunt hem altijd opnieuw starten.
- Er wordt niets geblokkeerd. Je kunt de app gewoon blijven gebruiken terwijl de rondleiding loopt, en je kunt het maatje opzij slepen.
- Heb je geen maatje aanstaan, dan komt Clippy alleen voor de rondleiding langs en vertrekt weer zodra die pauzeert of eindigt. Je maatje-instelling verandert niet. Heb je zelf een maatje, dan wordt wat het tijdens de rondleiding had willen zeggen achtergehouden en daarna samengevat.
- In een browser die de app nog niet eerder heeft gebruikt, biedt een balk onderaan het venster de rondleiding één keer aan: **Rondleiding starten**, **Nu niet** (bij het volgende bezoek vraagt hij het opnieuw) of **Niet meer vragen**.
- Zolang je geen kanaal hebt, worden de twee chatstappen overgeslagen.

Twee kortere rondleidingen laten zien wat de firmware van je radio toevoegt. Hun knoppen verschijnen in de Gebruikershandleiding en in het maatjesmenu zodra er een radio met die firmware verbonden is geweest:

- **Rondleiding MeshCore 1.18** (companion-firmware 1.18 of nieuwer): de opdrachtregel in **Instellingen > Radio** en op **Mijn node**, de opdrachtregel van een andere companion in een chat en in zijn contactinfo, de **Remote CLI**-toestemming en het sensordashboard. Een stap voor een contact of sensor wordt overgeslagen als je er geen hebt; de rondleiding opent de companion die je het laatst hebt gehoord, nooit het Meshcomod-contact.
- **Rondleiding meshcomod** (meshcomod-firmware): het paneel **Meshcomod (DMC-EV)**, de CAD-knop in de chatkop, het ingebouwde contact **Meshcomod** (wat je het stuurt, draait op de radio en gaat nooit via LoRa de lucht in), de opdrachtregel, en het **Companion-ontvangstfilter** met tellers en back-up. Stappen voor functies die jouw build niet heeft, worden overgeslagen.
- De eerste keer dat een browser zo'n radio ziet, biedt een kaartje die rondleiding één keer aan, ook als je de app al eerder gebruikte. Er staat steeds één kaartje in beeld, en na **Nu niet** of **Niet meer vragen** volgt er tot het volgende bezoek geen ander kaartje.

**Wat is er nieuw** laat na een update de zichtbare wijzigingen zien. Zijn er wijzigingen die deze browser nog niet heeft laten zien, dan meldt een balk onderaan **RTFM-EV is bijgewerkt** met het aantal. Een update zonder zichtbare wijzigingen geeft geen balk.

- **Laat zien** loopt ze met je langs, **Nu niet** vraagt het bij het volgende bezoek opnieuw, en **Deze update overslaan** laat ze zitten: alleen een latere update vraagt het weer.
- Een rondleiding heeft hoogstens de 8 nieuwste wijzigingen. De laatste stap zegt hoeveel er nog meer zijn; via de link **Changelog-EV** in **Instellingen > Over en links** vind je ze allemaal.
- Een wijziging die je nog niet kunt gebruiken (bijvoorbeeld zonder repeater of Apprise-koppeling) wordt overgeslagen en later aangeboden, zodra het wel kan.
- Pauzeer je, dan ga je later verder waar je was. Kwam er intussen nog een update, dan komen de wijzigingen daarvan erbij.
- De knop **Wat is er nieuw** in de Gebruikershandleiding en in het maatjesmenu laat de nieuwste wijzigingen altijd opnieuw zien.
- Zet de balk uit met **Rondleiding aanbieden na een update**, onder het thema bij **Instellingen > Weergave en toegankelijkheid**. Hij komt ook zonder maatje, en niet in een browser die de app voor het eerst opent.

<!-- id: layout -->

## De indeling

### Bovenbalk

Van links naar rechts toont de bovenbalk de appnaam, het statuslampje van de verbinding, een badge **Herhaalt** zolang de host-repeater gewapend is, en de batterij van de radio als je die inschakelt in **Instellingen > Weergave en toegankelijkheid**. Op brede schermen zie je ook een grafiekje met het live pakkettempo, de verbindingsstatus in tekst, en de radionaam met de korte publieke sleutel (klik op de sleutel om de volledige sleutel te kopiëren). Als de radio niet verbonden of gepauzeerd is, verschijnt een knop **Opnieuw verbinden** of **Verbinden**. Na een update van de server kan een regel onder de bovenbalk melden dat de database wordt bijgewerkt; wacht tot die verdwijnt en herstart de server niet. Daarna volgen de knop **Chatvenster** (opent het venster met alleen chat, zie hieronder), de knop **Instellingen** (een stip erop betekent dat er een nieuwere versie is), het taalmenu en de themaknop. De themaknop opent een venster met inklapbare onderdelen voor het kleurthema, de CRT-schermeffecten, **Toegankelijkheid** (kleurenblindmodus en leeslettertype) en het bureaubladmaatje; de onderdelen die je openklapt blijven de volgende keer open.

Met de thema's **MCEU Light** en **MCEU Dark** staan dezelfde knoppen op een computer- of tabletscherm op een andere plek. In de bovenbalk staan links de verbindingsstatus, het radiomenu (bij meerdere radio's), de batterij en de knop **Opnieuw verbinden**, in het midden een veld **Alles doorzoeken** dat het opdrachtenpalet opent, en rechts het grafiekje met het pakkettempo, de badge **Herhaalt**, **Soundscape** en de radionaam met de sleutel. De appnaam staat bovenaan de zijbalk, met ernaast de knop die de zijbalk inklapt. **Instellingen** staat onderaan de zijbalk, met daaronder drie knoppen: chatvenster, taal (een code van twee letters) en thema. De ingeklapte zijbalk heeft geen taalknop; klap hem uit of gebruik Instellingen.

Op een telefoon hebben deze twee thema's één balk bovenaan elke pagina. Van links naar rechts: de menuknop (een stip erop betekent ongelezen chats), de verbindingsstatus, het radiomenu (bij meerdere radio's), een stip die oranje is zolang de radio pakketten hoort, **Chats** met het aantal ongelezen berichten, en **Alles doorzoeken**. Tik op de verbindingsstatus voor de batterij, de radionaam met de sleutel, het pakkettempo, **Opnieuw verbinden** als de verbinding weg is, en Soundscape. Het menu bevat al het andere in één lijst: eerst je chats, dan **Hulpmiddelen**, en onderaan **Instellingen** met de knoppen voor chatvenster, taal en thema. De kop **Hulpmiddelen** blijft bij een lange lijst onderin staan; tik erop om naar de hulpmiddelen te gaan. Op de meeste toolpagina's scrolt de paginatitel mee met de pagina.

Op smalle schermen opent een menuknop helemaal links de zijbalk. In een gesprek opent de knop **Wissel van chat** (twee pijlen, links van de naam) een korte lijst met je favorieten en recente gesprekken; een stip erop betekent dat een ander gesprek ongelezen berichten heeft. Tik er een aan om het te openen, of **Alle chats** voor de volledige zijbalk. Met een MCEU-thema opent de knop **Chats** in de bovenbalk deze lijst, en staat er geen knop **Wissel van chat** bij de naam.

Op een telefoon staan in de chatkop alleen de meldingenbel en de favorietster naast de naam. Alle andere knoppen (zoals padontdekking, directe trace, locatie delen en verwijderen) staan in het menu **Meer acties** (drie puntjes). Rechtop gehouden toont een bericht de knop **Antwoorden**; tik op het bericht voor de andere acties. Op de toolpagina's staat voor de titel een knop om van chat te wisselen (niet met een MCEU-thema).

### Zijbalk

De zijbalk is de hoofdnavigatie. De secties, in de standaardvolgorde:

- **Favorieten:** favoriete kanalen en contacten, verdeeld over Favoriete kanalen, Favoriete companions, Favoriete repeaters, Favoriete roomservers en Favoriete sensoren, en **Favoriete hulpmiddelen**: de pagina's uit Hulpmiddelen die je een ster gaf (zie De zijbalk aanpassen).
- **Eigen nodes:** contacten waarvan je eigen radio de eigenaar is, of een radio die hij vervangen heeft als die koppeling **Eigen nodes** overneemt. Alleen zichtbaar als er minstens één is.
- **Kanalen:** je kanalen. Een pictogram naast de kop opent het importeren en exporteren van kanalen.
- **Contacten:** alle contacten, met filterknoppen voor Alle, Companions, Sensoren, Repeaters en Roomservers.
- De **Contactgroepen** die je zelf aanmaakt.
- **Hulpmiddelen:** de analyse- en hulpweergaven (zie Hulpmiddelen). Deze sectie is eerst ingeklapt; klik op de kop om hem te openen.

Elke sectie kun je in- en uitklappen, en ook elke groep daarbinnen, zoals Favoriete repeaters, Repeaters onder Contacten of een groep hulpmiddelen. De kop van een sectie is groot en heeft een achtergrond, de kop van een groep is kleiner; alles daaronder is een item. Sorteerknoppen in de koppen wisselen tussen recente activiteit en alfabetische volgorde. Aantallen ongelezen berichten en vermeldingen staan bij de rijen, en **Alles als gelezen markeren** wist ze allemaal. Het zoekvak filtert kanalen en contacten op naam. Als de chats een eigen kolom hebben (zie **Chatlijst** hieronder), filtert het de hulpmiddelen en je favoriete hulpmiddelen op naam.

De knop linksboven in de zijbalk (of de toets `[`, als je niet in een veld typt) klapt hem in tot een smalle balk en weer uit. De smalle balk toont één pictogram per groep hulpmiddelen (Chathulpmiddelen, Kaart, Bewaking enzovoort, in je eigen volgorde). Klik op een pictogram om ernaast een menu met de hulpmiddelen van die groep te openen; met het toetsenbord opent Enter, spatie of de pijl naar rechts het menu, ga je met de pijlen omhoog en omlaag door de lijst en sluit Escape of de pijl naar links het. De groep met de geopende pagina is gemarkeerd, en in het menu ook het geopende hulpmiddel. Een stip op Bibliotheek betekent dat de Kanaalzoeker actief is. Een groep met maar één zichtbaar hulpmiddel toont dat hulpmiddel en opent het direct. Heb je liever één pictogram per hulpmiddel, kies dan **Elk hulpmiddel** onder Instellingen > Weergave en toegankelijkheid > **Ingeklapte zijbalk**; de keuze wordt in deze browser bewaard.

Als de chats in de zijbalk staan (**Chatlijst** op **In de zijbalk**, of een scherm smaller dan 1100 pixels), toont de balk onder de hulpmiddelen je favoriete hulpmiddelen als pictogrammen, je favoriete chats en dan je meest recente gesprekken, als kleine avatars met hun aantal ongelezen berichten (rood bij een direct bericht of een vermelding). Wijs een avatar aan, of ga er met Tab naartoe, om de naam te zien; klik erop om het gesprek te openen. De balk volgt je zijbalkinstellingen: verborgen secties en favorietengroepen blijven verborgen, en geblokkeerde contacten en gedempte kanalen staan niet in de lijst met recente gesprekken. Op tabletbreedte (768 tot 1099 pixels) begint de zijbalk als smalle balk; zodra je hem zelf in- of uitklapt, blijft die keuze op elke breedte staan tot **Standaardwaarden herstellen**. Favoriete hulpmiddelen blijven op de balk staan als de chats een eigen kolom hebben.

**Kanaal/contact toevoegen** bovenaan opent het venster Nieuw gesprek.

### Chatlijst

Op een scherm van 1100 pixels of breder hebben je chats een eigen kolom tussen de zijbalk en het gesprek, en houdt de zijbalk alleen de navigatie: **Kanaal/contact toevoegen**, je favoriete hulpmiddelen, de groepen hulpmiddelen en Instellingen. Waar de chats staan kies je onder Instellingen > Weergave en toegankelijkheid > **Chatlijst**: **Aparte kolom** (op elke pagina behalve Instellingen), **Aparte kolom, alleen bij chats** (waarmee een nieuwe browser begint) of **In de zijbalk** (de secties hierboven). Met **alleen bij chats** is de kolom zichtbaar zolang een kanaal, een chat met een contact of de infopagina van een contact open is, en krijgen andere pagina's zoals de kaart of Mesh Health de volle breedte. Bovenaan de zijbalk (en in de smalle balk) staat dan **Chats**, met je aantal ongelezen berichten (in de smalle balk een stip), rood bij een direct bericht of een vermelding, dat je terugbrengt naar de chat die je het laatst open had, of de eerste in de lijst. De zoekopdracht, het filter, de scrollpositie en de ingeklapte stand van de kolom blijven bewaard zolang ze verborgen is. De keuze wordt in deze browser bewaard. Op smallere schermen en telefoons staan de chats altijd in de zijbalk, de smalle balk en het menu.

De kolom toont elk kanaal en contact, nieuwste bericht eerst, met je favorieten bovenaan. Elke rij toont de avatar van het contact of een gekleurd vlak met de beginletters van het kanaal, de naam (je eigen naam voor een contact als je die gaf), de tijd van het laatste bericht en dat bericht op één regel als "afzender: tekst" (**Jij:** voor je eigen bericht). Ongelezen berichten staan als aantal, rood bij een direct bericht of een vermelding. Een gedempt kanaal toont een doorgestreepte bel.

- De knoppen **Alle**, **Kanalen**, **Contacten** en **Favorieten**, plus één per contactgroep, filteren de lijst. Het zoekvak filtert op naam, eigen naam of het begin van de sleutel.
- De sorteerknop wisselt tussen **Recente activiteit** en **Naam**.
- **Alles als gelezen markeren** (het dubbele vinkje) wist alle aantallen ongelezen berichten.
- Met de pijltjestoetsen ga je door de lijst, Home en End springen naar begin en eind, en Enter opent de chat. Vanuit het zoekvak brengt de pijl omlaag je in de lijst.
- De inklapknop maakt van de kolom een smalle strook avatars met een stip bij ongelezen chats; wijs er een aan om de naam te zien. De kolom onthoudt of hij ingeklapt was.

In de kolomweergave laat **Zijbalk aanpassen** Sectievolgorde en Favorietenvolgorde weg, omdat die alleen de chatsecties van de zijbalk ordenen. Contactgroepen werken daar nog wel en staan als filterknoppen in de kolom.

### De zijbalk aanpassen

Met de knop **Zijbalk aanpassen** (naast Kanaal/Contact toevoegen) kun je:

- Secties, hulpmiddelen en favorietengroepen herschikken (Sectievolgorde, Gereedschapsvolgorde, Favorietenvolgorde). Onder Gereedschapsvolgorde verplaatsen de knoppen omhoog en omlaag bij een groepskop de hele groep (Kaart, Bewaking, Pakkettools enzovoort); hulpmiddelen verplaats je binnen hun groep.
- Een sectie of hulpmiddel verbergen (**Verbergen uit zijbalk** / **Tonen in zijbalk**).
- Een hulpmiddel met de ster favoriet maken. Dat kan ook in de lijst zelf: wijs een hulpmiddel aan, of ga er met Tab naartoe, en klik op de ster aan het eind; op een aanraakscherm houd je het hulpmiddel ingedrukt en kies je **Toevoegen aan favorieten**. Het staat dan ook onder Favorieten > **Favoriete hulpmiddelen**, en met dezelfde ster of dezelfde druk haal je het weer weg. Onder Favoriete hulpmiddelen in dit paneel bepaal je de volgorde.
- **Contactgroepen** aanmaken. Een groep wordt een eigen sectie in de zijbalk. Je voegt items aan groepen toe vanuit het infopaneel van een contact of kanaal, en een item kan in meerdere groepen zitten. Als je een groep verwijdert, blijven de contacten en kanalen bestaan. Hernoemen of verwijderen kan hier, onder **Contactenoverzicht > Groepen bewerken**, of met de knoppen naast de groep in de info van een contact of kanaal. Een groepsnaam is hooguit 64 tekens en hoofdletters en kleine letters tellen als dezelfde naam: een groep hernoemen naar de naam van een andere vraagt of de twee moeten worden samengevoegd, en een groep aanmaken met een gebruikte naam voegt toe aan die groep.
- **Standaardwaarden herstellen** zet de volgorde terug en toont alles weer. Je favorieten blijven.

Een favoriet hulpmiddel blijft ook onder Hulpmiddelen staan, tenzij je het daar verbergt: een verborgen hulpmiddel dat favoriet is, staat nog steeds onder Favorieten. Zo kun je verbergen wat je zelden gebruikt, of de hele sectie Hulpmiddelen, en een korte eigen lijst houden. Een pagina die uitgeschakeld is, zoals Spam Guard, verdwijnt uit de lijst en komt terug als je hem inschakelt. Favoriete hulpmiddelen worden met de zijbalkvolgorde op de server bewaard, dus elke browser toont ze.

### Opdrachtenpalet

Druk op Ctrl+K (Cmd+K op macOS) om het opdrachtenpalet te openen en typ om naar gesprekken, instellingen en hulpmiddelen te springen. Druk op `[` om de zijbalk in of uit te klappen. Druk op `?` (of gebruik **Sneltoetsen** bovenaan deze handleiding) voor de lijst met alle sneltoetsen.

### Uitleg op aanraakschermen

Veel badges, pictogrammen en ingekorte waarden hebben een toelichting die een muis toont als je erboven zweeft. Tik op een aanraakscherm op zo'n onderdeel om de toelichting in een klein tekstballonnetje te zien. Tik er opnieuw op, tik ergens anders of scrol om het te sluiten. Knoppen en links veranderen niet: een tik daarop doet waar ze voor zijn.

### Gespreksvenster

Het grote vlak rechts toont wat je gekozen hebt: een chat, een contactpagina, een repeaterdashboard of een hulpmiddel. Het adres in de browser volgt de weergave (bijvoorbeeld `#map` of `#settings/radio`), zodat je weergaven als bladwijzer kunt opslaan. Met **Laatste gesprek opnieuw openen** aan (Instellingen > Berichten en chat) opent het kale adres je laatste chat weer.

### Chatvenster

De knop **Chatvenster** in de bovenbalk opent een apart, lichter venster dat alleen berichten doet, ingedeeld als een klassieke IRC-client: gesprekken links, de chat in het midden en de recente afzenders van die chat rechts. Het werkt zelfstandig, dus je kunt het hoofdtabblad sluiten en alleen dit venster open houden. Het laadt de kaart, de pakketfeed en de andere hulpmiddelen niet, en vraagt de server om de ruwe pakketstroom weg te laten.

Alles in een chat werkt zoals in de hoofdapp: de knoppen in de chatkop, berichtacties, het invoerveld, inloggen op rooms, contact- en kanaalinfo, **Nieuw** (een gesprek starten of een kanaal toevoegen) en **Zoeken**. Alles wat geen chat is (de kaart, het kanaalregister, een repeaterdashboard, Instellingen) opent in de hoofdapp.

De knoppenbalk heeft deze extra's:

- **Regels / Ballonnen:** klassieke regels (`[tijd] <Naam> tekst`) of de gewone berichtballonnen. Bij regels klik je op een naam om die afzender te noemen en op het stipje ervoor om de contactinfo te openen.
- **Skin:** **mIRC**, **mIRC donker**, of **App-thema** om het thema uit de hoofdapp te volgen.
- **Losmaken:** opent de huidige chat in een eigen klein venster.
- **Hoofdapp:** opent de volledige app op hetzelfde gesprek.

Skin en weergave worden per browser bewaard. Zolang er een hoofdtabblad open is, laat het chatvenster het vermeldingsgeluid en de browsermeldingen aan dat tabblad over, zodat niets dubbel klinkt. De lijst rechts toont wie er in de geladen berichten heeft gesproken; MeshCore-kanalen hebben geen ledenlijst.

<!-- id: messaging -->

## Berichten

### Een gesprek beginnen

Klik op **Kanaal/contact toevoegen**. Het venster heeft deze tabbladen:

- **Contact:** vul een naam, de publieke sleutel van 64 hexadecimale tekens en een type in. Om de sleutel voor je in te laten vullen, plak je in **Plak analyzer-link of publieke sleutel** een node-link van een van je analyzersites (Instellingen > Gegevens en opslag > Externe analyzers), een losse publieke sleutel of een `#add-contact`-link (zie hieronder). Een onbekende link geeft een melding in plaats van een gok. Plakken vult alleen het formulier in: het contact wordt toegevoegd als je op **Aanmaken** klikt.
  **Locatie (optioneel):** typ een breedte- en lengtegraad, plak een `lat, lon`-paar in een van de velden of gebruik **Kies op kaart...**. Vul beide in of geen van beide; `0, 0` telt als geen. Het wordt opgeslagen als de handmatige locatie van het contact (dezelfde die je in de contactinfo kunt aanpassen) en wordt dus alleen gebruikt zolang de node zelf geen positie adverteert (of altijd, zie **Instellingen > Kaart en locatie > Handmatige locaties**). Voeg je een bestaand contact opnieuw toe met beide velden leeg, dan blijft de locatie behouden. Er wordt niets verzonden.
- **Add-contact-link:** als je `#add-contact?pubkey=<64 hex>&name=<naam>` op je RTFM-EV-adres opent, opent dit tabblad met de sleutel en naam ingevuld. De link voegt het contact nooit zelf toe en verdwijnt uit de adresbalk, zodat herladen het formulier niet opnieuw opent. De naam is platte tekst, maximaal 32 tekens. De typelijst heeft Client, Repeater en Room Server; een sensor kun je zo niet toevoegen.
- **Contactlink:** plak een `meshcore://`-link uit een andere MeshCore-client. De handtekening van de advert wordt gecontroleerd voordat het contact wordt geïmporteerd. Er wordt niets verzonden.
- **Privékanaal:** vul een naam en een sleutel van 32 hexadecimale tekens in, of genereer een willekeurige sleutel. Plak een kanaal dat iemand met je deelt in **Kanaallink** (zie **Een kanaal delen** hieronder).
- **Hashtagkanaal:** word lid van een openbaar hashtagkanaal. De sleutel wordt afgeleid van de kanaalnaam, dus iedereen die dezelfde naam typt komt in hetzelfde kanaal.
- **Kanalen in bulk toevoegen:** plak meerdere namen van hashtagkanalen (één per regel, of gescheiden door spaties of komma's). Dit tabblad verschijnt alleen als je Alt (Option op macOS) ingedrukt houdt terwijl je op Kanaal/Contact toevoegen klikt.

Kanaalnamen mogen maximaal 32 bytes zijn, inclusief de `#`. Standaard worden namen omgezet naar kleine letters, cijfers en streepjes. Zet **Hoofdletters, spaties en uitgebreide tekens toestaan** aan om de naam precies zoals getypt te hashen, zoals andere MeshCore-clients dat doen. Als er opgeslagen pakketten zijn die nog niet ontsleuteld konden worden, biedt het venster aan de nieuwe sleutel daarop te proberen.

### Een kanaal delen

Open de info van een kanaal door op de naam in de chatkop te klikken. **Kanaal delen** toont een QR-code en een `meshcore://channel/add`-link waarmee MeshCore-apps een kanaal toevoegen. **Link kopiëren** kopieert de link en **QR-afbeelding opslaan** downloadt de code als PNG. Bij een privékanaal blijven de code en de link verborgen tot je op **QR-code tonen** klikt; de twee knoppen werken ook zonder ze te tonen. Een regio die voor het kanaal is ingesteld, gaat mee in de link. De link bevat de kanaalsleutel, dus wie de link heeft, kan het kanaal lezen. De code wordt in je browser gemaakt en er wordt niets verzonden.

Een kanaal uit een link voeg je toe met **Kanaal/contact toevoegen**, tabblad **Privékanaal**, door de link in **Kanaallink** te plakken. De naam en sleutel worden ingevuld en er wordt niets toegevoegd totdat je op **Aanmaken** klikt. Een kanaallink in een chatbericht verschijnt als de kanaalnaam met **Kanaal toevoegen**, dat eerst om bevestiging vraagt. Een kanaal dat je al hebt, blijft zoals het is. Een link waarvan de naam met `#` begint maar de sleutel niet bij die naam hoort, wordt geweigerd.

### Community's en importeren/exporteren

Het pictogram naast de kop Kanalen opent **Kanalen importeren / exporteren**. Exporteren slaat je kanalen op als tekstbestand, één per regel, en importeren leest zo'n bestand in. Elke regel is `naam - sleutel`; namen worden precies zo geschreven en gelezen, en de naam van een hashtagkanaal begint met `#`. Een bestand van een eerdere versie had `#` voor elke naam: bij het importeren wordt die weer verwijderd bij kanalen waarvan de sleutel niet bij die hashtagnaam hoort. Een kanaal dat je al hebt wordt overgeslagen, niet hernoemd. Op het tabblad **Community's** word je lid van een meshcore-open-community door de code te plakken of de QR-code te scannen (camera of afbeelding). Communitykanalen gebruiken sleutels die van het gedeelde geheim worden afgeleid, dus ze werken samen met meshcore-open. Scannen met de camera vereist HTTPS of `localhost`.

### Lezen en versturen

- Typ in het berichtvak en verstuur. Tot 30 seconden na het versturen van een kanaalbericht kun je het opnieuw versturen. Directe berichten die na alle pogingen geen bevestiging krijgen, tonen **Mislukt**.
- **Later verzenden** (de klokknop naast **Verzenden**, in directe berichten aan personen) zet het getypte bericht in **Postvak uit** en verstuurt het niet meteen. Kies **Zodra ... weer gehoord wordt** om het te versturen bij het eerstvolgende nieuwe teken van dat contact (een nieuw direct bericht van het contact, of een advert dat nieuwer is dan de adverts die al ontvangen zijn; een advert dat niet nieuwer is telt niet), of **Op een vast tijdstip...** om een dag en tijd te kiezen. Wachtende berichten staan in een strook boven het berichtvak, elk met waarop het wacht, **Nu verzenden** en **Annuleren**; **Hele postvak uit** in hetzelfde menu toont de wachtende berichten van alle contacten. Als het moment daar is, gaat het bericht de lucht in zoals elk direct bericht en verschijnt het in de chat. Zonder bevestiging volgt een nieuwe poging na 2, 5, 15 en 30 minuten (een bericht dat op het contact wacht, wacht ook tot het contact weer gehoord is), 5 pogingen in totaal; daarna staat het als **mislukt** in de strook, met **Opnieuw proberen** en **Verwijderen**. Per contact is er steeds maar een wachtend bericht onderweg en latere berichten houden hun volgorde. Zolang de radio niet verbonden is, wordt er niets verstuurd: een tijdstip dat intussen voorbij is, wordt later alsnog verstuurd zodra de radio terug is. Postvak uit staat op de server, overleeft dus een herstart en is in elke browser gelijk. Een contact met een wachtend bericht blijft in de contactlijst van de radio. Later verzenden is er niet voor kanalen, repeaters, roomservers en het meshcomod-commandocontact.
- De **Emoji-kiezer** heeft zoeken, recente emoji en huidskleuren. Hij toont hoeveel bytes elke emoji kost, want berichten hebben een maximale grootte.
- Berichten die de radio waarschijnlijk zou afkappen, of die het via meerdere repeaters misschien niet redden, worden onder het invoerveld gemarkeerd.
- Berichten tonen het aantal hops en, met **Padhopbreedte tonen** aan, de breedte van elke hop-ID. Klik op het pad van een bericht om de route en eventuele gehoorde echo's te zien.
- SMAZ-gecomprimeerde berichten van andere clients worden gedecodeerd getoond. Afbeeldingen die via meshcore-open zijn verstuurd, verschijnen als plaatshouder "Afbeelding (niet ondersteund)".
- **Gecomprimeerd versturen (SMAZ)**, het krimp-pictogram in de chatkop (op een telefoon in het menu **Meer acties**), comprimeert de tekst die je in die chat verstuurt, zodat een langer bericht in één pakket past. Het staat standaard uit en wordt per chat in deze browser onthouden. **Alleen apps die SMAZ lezen, zoals MeshCore Open en RTFM-EV, tonen deze berichten. Alle anderen zien onleesbare tekst die begint met `s:`**, dus gebruik het alleen waar je weet wat de anderen draaien. Zolang het aan staat telt de teller onder het berichtveld de bytes die de lucht in gaan en noemt hij de grootte zonder compressie. Een bericht dat niet kleiner zou worden gaat als gewone tekst weg, en de regel onder het veld zegt dat. Afbeeldingen, GIF's, locaties, reacties, noodberichten en andere berichten met een eigen formaat worden nooit gecomprimeerd, en ook niets wat je naar een repeater of sensor stuurt. Een kanaalbericht blijft ook gewone tekst zolang je radionaam een `:`, `[` of `]` bevat, omdat ontvangers het gecomprimeerde deel dan niet kunnen vinden. Je chat, zoeken en antwoorden houden de leesbare tekst, en opnieuw versturen stuurt dezelfde bytes nog eens.
- **Gesplitste berichten**: sommige afzenders knippen een lange tekst in genummerde delen, zoals `(1/3) ...` (meshmonitor), `[1/3] ...` (mesh-client) of `... (1/3)` (meshcore-bot). RTFM-EV toont zo'n reeks als één bericht: de tekst van de delen op volgorde samengevoegd, zonder de nummers. Delen horen bij elkaar als ze van dezelfde afzender in dezelfde chat komen, hetzelfde totaal hebben en binnen 10 minuten binnenkomen; één los deel, of een getal elders in de tekst, blijft zoals het is. Het label naast de tijd zegt **3 delen**, of **2 van 3 ontvangen** als een deel ontbreekt (in de tekst getoond als `…`). Klik erop om elk origineel deel te zien met eigen tijd, hops en acties (beantwoorden, reageren, bladwijzer, verwijderen). Een herhaalde kopie van een deel staat erbij als **Dubbel** en wordt niet twee keer samengevoegd. Dit verandert alleen de weergave; de opgeslagen berichten blijven zoals ontvangen. Zet het uit met **Gesplitste berichten groeperen** in Instellingen > Berichten en chat. Een losse `1/3` aan het eind van een bericht wordt standaard niet gebruikt, omdat andere berichten zoals batterijwaarschuwingen ook zo eindigen; vink **Ook een losse "1/3" aan het eind groeperen** aan om die mee te nemen.
- **Chatopmaak** van andere apps zoals MeshCore Open wordt opgemaakt getoond: `**vet**`, `__cursief__`, `_onderstreept_`, `~~doorgehaald~~`, tekst tussen drie backticks in mono, en kleurtags zoals `[r]rood[/r]` (sleutels lb, bk, gr, r, g, b, y, o, p, w; de kleuren volgen je thema en de kleurenblindmodus). Woorden als `snake_case` blijven zoals getypt. Een citaat-antwoord (`@[Naam] >begin van hun bericht` op de eerste regel) toont het geciteerde bericht boven het antwoord: klik erop om ernaartoe te springen. Is dat bericht niet geladen, dan staat het geciteerde begin er met een opmerking. Zoeken, bladwijzers, meldingen en push tonen de tekst zonder tekens. Zet **Chatopmaak weergeven** uit in Instellingen > Berichten en chat om berichten precies te zien zoals ze binnenkwamen. Een antwoord uit MCO Advanced (MCMP) noemt precies het bericht waarop het reageert: dat citaat verschijnt ook als het bericht niet geladen is, en meldt dat het niet gevonden is als het bericht verwijderd of verlopen is. RTFM-EV voegt geen opmaak toe aan wat je verstuurt. **Antwoorden** zet `@[Naam] >eerste 10 tekens...` in het berichtvak, zodat MeshCore Open en RTFM-EV tonen op welk bericht je reageert; in een room noemt het de schrijver van het bericht. Het citaat gaat mee met je antwoord en telt mee in de byteteller. Zet **Citeer het bericht bij beantwoorden** uit in Instellingen > Berichten en chat om alleen `@[Naam]` te sturen.
- **Geverifieerde afzenders**: MCO Advanced (MCMP v3) kan een kanaalbericht ondertekenen met de sleutel van de node van de afzender. RTFM-EV controleert die handtekening bij binnenkomst, met de volledige sleutels van bekende contacten met precies die naam. Een groen schild betekent dat een van die sleutels het ondertekende; houd de muis erboven voor de vingerafdruk van de sleutel. Een handtekening bewijst welke sleutel ondertekende, niet wie een naam gebruikt: twee nodes kunnen dezelfde naam hebben. Een grijs schild met een vraagteken betekent dat het bericht ondertekend is maar niet bevestigd kon worden: nog geen bekend contact met die naam heeft een volledige sleutel, of de handtekening paste niet (een hernoemde node of een gewijzigd bericht kan dit veroorzaken). Niet-ondertekende berichten tonen niets. De controle gebeurt eenmaal, bij binnenkomst; RTFM-EV ondertekent nooit wat je verstuurt.
- Scopebadges laten zien of een kanaalbericht Direct (0 hops), Zonder scope (gewone flood) of met een regioscope gehoord is.

### Acties op een bericht

Beweeg over een bericht voor **Reageren**, **Antwoorden** (niet bij je eigen berichten), **Markeren als ongelezen vanaf hier** (opgeslagen op de server, dus elke browser ziet het), **Verwijderen**, en **Opnieuw proberen** bij mislukte directe berichten.

- Reacties en antwoorden gebruiken de platte-tekstnotatie die andere MeshCore-clients begrijpen. Een ontvangen reactie laat zien bij welk bericht hij hoort.
- **Verwijderen** haalt het bericht alleen uit je lokale geschiedenis. Er wordt niets verstuurd en andere clients houden hun kopie.
- **Deel hoe dit bericht reisde** (bij berichten met een pad, en als **Delen** in de padweergave) maakt een afbeelding van de routes waarlangs het bericht je radio bereikte: een kaart met de afzender, de hops en je radio, de berichttekst en tot vier cijfers (routes, hops, hemelsbrede afstand, beste SNR bij je radio). Daarna volgt een animatie (GIF) die de routes hop voor hop tekent. **Delen** opent het deelmenu van je apparaat, **Afbeelding kopiëren** kopieert de afbeelding; beide werken alleen via HTTPS of localhost. **Afbeelding downloaden** en **Animatie downloaden** werken altijd. **Mijn positie verbergen** tekent de routes als schema in plaats van op een kaart, zonder nodenamen of echte richtingen, en wordt in deze browser onthouden; de titel, de tekst en de cijfers (ook de hemelsbrede afstand) blijven op de afbeelding. Er wordt niets via de radio verstuurd. Met een MCEU-thema heeft de afbeelding de stijl van de EU MeshCore Analyzer: de kaart vult de hele afbeelding en de tijd staat rechtsboven in UTC.
- Hetzelfde soort afbeelding zit achter **Delen** bij een traceresultaat (elke hop met de SNR die daar gehoord is, de route heen en terug), bij de **Radar direct gehoord** in Mijn node (de nodes die je radio direct hoort), in de kop van Mesh Health op tabbladen met een tijdvenster (de gehoorde nodes en de pakketten per uur), in de filtersecties van een SNMP-nodepagina, in de geschiedenis van het ontvangstfilter van de companion, als **Delen als afbeelding** op het tabblad Spam & bots (met **Grootste bronnen tonen**, standaard uit) en naast de totalen van de hostrepeater (alleen een afbeelding). **Mijn positie verbergen** is er bij de afbeeldingen van berichten, traces en de radar.

### Vertalen

**Vertalen** (het taalicoon bij de acties van een bericht) laat een taalmodel het bericht vertalen naar de taal waarop de app staat. Het is er alleen als de modelaanbieder en het model onder **Instellingen > Berichten en chat** zijn ingevuld en aanstaan (dezelfde die de samenvattingen van ongelezen berichten schrijven), en niet bij afbeeldingen of reacties.

- Eén bericht per klik, alleen als je erom vraagt. De vertaling staat onder het origineel met **Machinevertaling door** en de naam van het model; die kan fout zijn, dus controleer wat ertoe doet. **Vertaling verbergen** (hetzelfde icoon, of het kruisje) klapt hem weer in.
- Als het model vindt dat het bericht al in jouw taal is, staat er **Al in jouw taal**.
- Elk antwoord wordt op de server bewaard per bericht, taal en model, dus nog eens vertalen gaat meteen. Een ander model geeft een nieuwe vertaling. Het bericht verwijderen, of de bewaartermijn, ruimt hem ook op.
- De tekst van het bericht dat je vertaalt gaat naar de modelaanbieder die je hebt ingesteld. Standaard is dat een eigen Ollama-server; bij een gehoste aanbieder verlaat de tekst deze computer en kan het geld kosten. Er gaat niets via de radio, en wat je zelf verstuurt wordt niet vertaald.
- **Kan de Ollama-server niet bereiken** betekent dat de server of het model niet antwoordde; controleer het adres en het model in Instellingen en kies **Opnieuw proberen**. Bij een andere aanbieder noemt de melding de reden, zoals een geweigerde sleutel of geen tegoed.

### Vermeldingen

Als iemand je naam noemt in een kanaal dat je niet open hebt, verschijnt dat in de vermeldingsticker (zet die aan met **Vermeldingsticker tonen** in Instellingen > Radio). Klik op een vermelding om naar het bericht te springen. Hashtagkanalen die in berichten genoemd worden, kunnen automatisch aan het kanaalregister worden toegevoegd met **Vermelde kanalen automatisch aan register toevoegen**.

### MeshDeck

Tools > **MeshDeck** toont kolommen naast elkaar die elk één ding volgen dat je kiest: een kanaal, een DM of room, of een woord of zin. Gebruik **Kolom toevoegen** en kies de soort. Een trefwoordkolom zoekt in elk gesprek (**De hele mesh**) of in één kanaal dat je kiest, zonder op hoofdletters te letten; net als Berichten zoeken vindt hij ook de naam van een afzender in een kanaal.

- Nieuwe berichten verschijnen bovenaan elke kolom zodra ze binnenkomen. Als je in een kolom naar beneden bent gescrold, wachten ze achter een **N nieuw**-knop; klik erop om terug naar boven te gaan. Valt de verbinding met de server weg en komt die terug, dan haalt elke kolom de berichten op die hij gemist heeft.
- Elke kaart toont de afzender, het bericht met links en badges (noodmelding, handtekening), en het aantal hops, hoe vaak het gehoord is en de tijd. In een trefwoordkolom over de hele mesh noemt de kaart ook het gesprek. Klik op een kaart om het bericht in de chat te openen.
- De filterknop van een kolom toont alleen afzenders waarvan de naam een tekst bevat, en verbergt spam, duplicaten, misvormde berichten, treffers op naampatroon, bots of kanaalberichten zonder regio. Een nieuwe kolom begint met de verbergfilters die je in de chat gebruikt.
- Verplaats een kolom door de kop te slepen, of met **Naar links** en **Naar rechts** in het **...**-menu, waar ook **Kolom verwijderen** staat. **Kolommen sorteren** (de pijlen naast **Kolom toevoegen**) zet ze op volgorde op naam, op soort of op nieuwste bericht.
- Hetzelfde **...**-menu bepaalt de volgorde van de kaarten: **Nieuwste eerst**, **Oudste eerst** (nieuwe berichten komen onderaan binnen), **Vaakst gehoord eerst** of **Minste hops eerst** (nieuwe berichten komen meteen op hun plek).
- De kolommen worden op de server bewaard, dus ze zijn in elke browser en op elk apparaat hetzelfde.
- Op een telefoon toont MeshDeck één kolom tegelijk; kies hem bovenaan in de keuzelijst.

MeshDeck leest alleen: er is geen berichtvak en er wordt niets via de radio verzonden.

### Dashboards

Hulpmiddelen > **Dashboards** bevat pagina's die je zelf uit kaarten opbouwt. Elk dashboard dat je maakt staat onder **Dashboards** in de zijbalk. Dashboards worden op de server bewaard, dus iedereen die deze installatie opent ziet dezelfde.

- **Nieuw dashboard** vraagt om een naam (typ die en druk op Enter, of op **Aanmaken**) en opent het lege dashboard. **Volgorde wijzigen** zet de volgorde van de lijst en van de regels in de zijbalk.
- Druk op een dashboard op **Bewerken**. **Kaart toevoegen** opent de catalogus, per soort gegroepeerd; een nieuwe kaart komt onderaan. Sleep een kaart aan de titelbalk en wijzig de grootte vanuit de hoek rechtsonder. **Klaar** slaat op, **Annuleren** gooit de wijzigingen weg.
- Elke kaart heeft in de bewerkmodus ook knoppen, zodat je met toetsenbord of touchscreen hetzelfde kunt: **omhoog**, **omlaag**, **naar links**, **naar rechts**, **breder**, **smaller**, **hoger**, **lager**, instellingen (als de kaart die heeft) en **verwijderen**.
- De kaarten: **Notitie** (je eigen tekst; schrijf die in de kaartinstellingen), **Batterij (eigen radio)** (de laatste batterijspanning van de verbonden radio) en, onder **Mijn node**, elk onderdeel en elke grafiek van de pagina Mijn node als eigen kaart. De app-kaarten en de entiteitkaarten staan hieronder.
- Een grafiekkaart van Mijn node volgt het tijdsbereik van het dashboard, of een eigen bereik: open in de bewerkmodus de instellingen en kies **Eigen tijdvak**. De kaart toont dat bereik dan naast de titel.
- Kaarten zonder iets om te tonen (bijvoorbeeld **Ontvangstfouten** bij een radio die ze niet telt) worden buiten de bewerkmodus weggelaten, en de kaarten ernaast schuiven op. In de bewerkmodus tonen ze "Nog geen gegevens", zodat je ze toch kunt plaatsen.
- Is er meer dan één radio, dan kiest een keuzelijst **Radio** naast het tijdsbereik van welke radio de kaarten batterij, ruisvloer en zendtijd tonen (zie Mijn node). De vernieuwknop laadt de gegevens van alle kaarten opnieuw.
- **Entiteitkaarten** (**Waarde**, **Meter**, **Grafiek**, **Status**) tonen één meetwaarde van één node, of van je eigen radio. Kies in de kaartinstellingen de node (zoek op naam of het begin van de sleutel, of kies **Eigen radio**), dan de **Meetwaarde** en eventueel een **Label**. De lijst met meetwaarden bevat wat voor die node is opgeslagen: LPP-sensoren uit contacttelemetrie (per kanaal), repeatertelemetrie (batterij, ruisvloer, pakkettellingen en meer; alleen repeaters), SNMP-waarden, **Laatst gehoord**, **Node watch-meldingen** en, voor repeaters en roomservers, de SNR en RSSI van pakketten die zij aan jou doorgaven. Voor je eigen radio: batterij, ruisvloer, TX- en RX-zendtijd, RX-fouten en pakketten per uur. Met meer dan één radio volgen batterij, ruisvloer, zendtijd en RX-fouten de **Radio**-kiezer van het dashboard; pakketten per uur is altijd van de standaardradio.
  - **Waarde** toont de nieuwste meting met eenheid en leeftijd. **Meter** toont die op een schaal (je **Minimum** en **Maximum**, anders het gebruikelijke bereik van de meetwaarde) en kleurt oranje buiten **Waarschuwen onder** en **Waarschuwen boven**. **Grafiek** tekent de meetwaarde over de tijdsperiode van het dashboard, of over een eigen **Tijdsperiode**. **Status** zegt **OK**, **Waarschuwing** (buiten de drempels) of **Verouderd** (de nieuwste meting is ouder dan **Verouderd na**; bij Laatst gehoord telt alleen de leeftijd).
  - Entiteitkaarten lezen alleen wat RTFM-EV al heeft opgeslagen: ze vragen een node nooit om telemetrie en pollen nooit SNMP. Is er niets opgeslagen, dan zegt de kaart dat en linkt naar de plek waar je het verzamelen aanzet: de info-pagina van de node (telemetrie volgen, Node watch), de SNMP-pagina van de node of de sensor (telemetrie-push).
  - Een kaart bewaart de publieke sleutel en de naam van de node. Geïmporteerd op een installatie die die sleutel niet kent, toont de kaart **Node niet bekend op deze installatie** met de naam; kies een node in de kaartinstellingen, waar het zoeken met die naam begint.
- Het tijdsbereik bovenaan hoort bij het dashboard en wordt ermee opgeslagen, voor kaarten die gegevens over tijd tonen.
- Het menu **...** heeft **Hernoemen**, **Dupliceren**, **Bestand exporteren** (een `.json`-bestand), **Code kopiëren** (een `RTFMDASH1:`-tekstcode om elders te plakken) en **Verwijderen**. Het ingebouwde dashboard **Mijn node** heeft in plaats van Hernoemen en Verwijderen **Standaard herstellen**.
- **Importeren** op de pagina Dashboards neemt zo'n bestand of code en voegt die toe als nieuw dashboard. Je ziet eerst de naam en het aantal kaarten. Een bestand van een nieuwere RTFM-EV-versie wordt met een melding geweigerd; kaarten die deze versie niet kent blijven bewaard, worden getoond als "niet ondersteund door deze versie" en ongewijzigd weer geëxporteerd. Kanaalsleutels zitten nooit in een export.
- Op een telefoon staan de kaarten onder elkaar in één kolom, van boven naar beneden en van links naar rechts zoals op de desktop. In de bewerkmodus kun je daar de volgorde en de hoogte van kaarten wijzigen; de volledige indeling bewerk je op een breder scherm.

#### App-kaarten

Deze kaarten tonen weergaven uit andere delen van de app. Elke kaart heeft instellingen (het tandwiel in de bewerkmodus).

- **Pakkettypes**, **Verzoekvolume** en **Spam & bots-verloop**: de grafieken uit Mesh Health. Ze volgen het tijdsbereik van het dashboard, of een eigen bereik uit de kaartinstellingen. Pakkettypes kan verdelen op type, route of hashgrootte, als lijnen of gestapeld; het spamverloop toont aantallen of aandelen.
- **SNMP-waarden**: de nieuwste opgeslagen SNMP-uitlezing van één node die je kiest, als lijst of in de brede dashboardindeling van de SNMP-pagina. De kaart leest alleen opgeslagen uitlezingen; nu uitlezen doe je op de SNMP-pagina.
- **Kaart**: een kleine kaart rond je eigen radio of een node die je kiest, met een zoomniveau naar keuze.
- **Kanaalfeed**: de berichten van één kanaal, zoals in een Mesh Deck-kolom, steeds bijgewerkt. Kies welke soorten berichten verborgen worden (spam, dubbele en zo verder). Een export bewaart alleen de naam van het kanaal: na een import wordt een hashtagkanaal op naam teruggevonden als het op die installatie bestaat, en moet een privékanaal opnieuw gekozen worden in de kaartinstellingen.
- **Node watch**: de nodes die je volgt en hun open meldingen, nodes met meldingen eerst. Een instelling toont alleen nodes met meldingen.

Een kaart over één node onthoudt de sleutel en de naam van die node. Noemt een geïmporteerde kaart een node die deze installatie niet kent, dan staat er "Node niet bekend op deze installatie" met de naam die de node had; kies een node in de kaartinstellingen.

Dashboards lezen alleen gegevens: niets erop wordt via de radio verzonden. De enige uitzondering is de kaart **Opdrachtregel van de radio**, die opdrachten op je eigen radio uitvoert, zoals op de pagina Mijn node.

### Noodmeldingen

RTFM-EV geeft een alarm als een ontvangen bericht een noodoproep is. Het luistert alleen: het verstuurt nooit een SOS, bevestigt er geen via de radio en stuurt er geen door.

- **MECP**-berichten (`MECP/<ernst>/<codes> [tekst]`, zoals mesh-client en andere MECP-apps ze sturen): **MAYDAY** (0) en **URGENT** (1) geven een alarm. **VEILIGHEID** (2), **ROUTINE** (3) en oefeningen (code `D01` of `D02`) krijgen alleen een markering in de chat. Een bericht van meer dan 200 bytes of in een andere vorm is geen MECP.
- **FieldMesh** `!SOS`-berichten geven alleen een alarm in een kanaal waarvan de naam "sos" bevat; in andere kanalen blijven het gewone berichten.
- Een **trefwoord** aan het begin van een bericht (zoals MCLite, standaard `SOS`, hoofdletters maken niet uit) staat uit tot je het aanzet, omdat het ook op gewone chat past.

Een alarm toont een rode balk boven de chat met de afzender, het kanaal, de codes zoals verstuurd en de tekst, met **Bericht openen**, **Op kaart tonen** (als het bericht een positie heeft), **Bevestigen** en **Alles bevestigen**. Het bericht krijgt een rode markering in de chat. De browser speelt een sirene af, Web Push stuurt een melding die in beeld blijft en het bureaubladmaatje zegt het. Een alarm klinkt en pusht ook bij gedempte gesprekken, gesprekken zonder push en in stille uren, en Spam Guard en de verbergfilters houden het niet tegen. Je eigen blokkeerlijst wel: een geblokkeerde afzender geeft geen melding. Meer dan drie alarmen van een afzender in 10 minuten, of meer dan vijf van wie dan ook in een minuut, blijven in de balk staan zonder sirene of push, omdat namen te vervalsen zijn. Bevestigen is lokaal en er wordt niets verstuurd.

Zet de vormen, het trefwoord en Web Push voor alarmen aan of uit onder **Instellingen > Meldingen en geluid > Noodmeldingen** (die gelden voor elke browser), samen met de sirene van deze browser, het volume en **Sirene testen**.

### Locaties en contacten delen

- De locatieknop (speldpictogram) in de chatkop voegt je radiolocatie in, de locatie van deze node, of een plek die je op een kaart kiest.
- Een contacttag in een bericht verschijnt als label met **Contact toevoegen**. **Deeltag kopiëren** in de info van een contact kopieert een tag die je kunt plakken.
- Onder **Chatverwerking** in Instellingen > Berichten en chat zet je klikbare links, linkvoorbeelden, herkenning van publieke sleutels en herkenning van coördinaten aan. Met linkvoorbeelden aan toont een link **Toon voorbeeld** en wordt er niets opgehaald tot je erop drukt; de server haalt dan de gelinkte pagina en de afbeelding op, dus je browser maakt geen verbinding met de site. **Altijd voor** een site laat de voorbeelden daarvan in deze browser vanzelf laden; de lijst staat onder de instelling, waar je een site er weer af haalt.

### Opties per gesprek

De bel in de chatkop opent de meldingsinstellingen: meldingen terwijl het tabblad open is, Web Push-meldingen als de browser gesloten is (vereist HTTPS), de geluiden van deze chat dempen, en **Kanaal dempen**. **Berichten filteren** verbergt berichten op hopgrootte. Andere knoppen in de kop zijn onder meer favoriet maken, een regio-override, Padontdekking en Directe Trace.

Onderaan het infopaneel van een kanaal verzendt **Kanaaldata verzenden (ontwikkelaars)** een binair datagram via flood naar het kanaal: een datatype in hex (0001-FFFF; FF00-FFFF zijn vrij om te testen) en tot 165 bytes inhoud in hex. Het gaat meteen de lucht in en wordt niet opgeslagen.

<!-- id: contacts-nodes -->

## Contacten en nodes

### Contactinfo

Klik op een avatar of naam om de info van een contact te openen. Op een computer is dat een volledige pagina in drie kolommen (Identiteit & acties, Jouw gegevens & telemetrie, Netwerk & activiteit). Op een telefoon opent het als zijpaneel. Je ziet onder andere:

- Type, publieke sleutel, laatst gehoord, afstand, hops en route. **Hopbreedte** toont de breedte van de route naar het contact en van de eigen advertenties van het contact; als die verschillen, staan ze er allebei (een directe route heeft geen hops, dan tellen alleen de advertenties). Er komt een waarschuwingsteken bij als de advertenties minder bytes per hop gebruiken dan jouw radio, ook als de route even breed is als de jouwe. De breedte van de route alleen geeft nooit een waarschuwing.
- **Berichtroutes (gescoord):** de routes die je directe berichten namen, gerangschikt op aflevering en snelheid. Alleen ter informatie.
- **Posities** door de tijd, **Recente Advertentiepaden**, en de dichtstbijzijnde repeaters op hops en op afstand. De lijsten met posities, TEAM-bakens en trackerposities hebben een schakelaar **Nieuwste eerst / Oudste eerst**.
- **Lussen (48 u):** opgeslagen pakketten waarvan het pad in de laatste 48 uur twee keer langs deze node kwam, per soort, met de meest recente (zie **Lussen** onder Meshgezondheid). Repeaters tonen het altijd; andere contacten alleen als een lus naar hen wijst.
- **Scope-controle (48 u):** op repeaters, de regio's die hij opgeeft naast de regio's die de laatste 48 uur van hem gehoord zijn (zie **Scope-controle** onder Meshgezondheid). **Geen lijst** betekent dat er nog geen regio-antwoord van hem is opgeslagen.
- **Ook Bekend Als** wanneer een contact meerdere namen heeft gebruikt.
- Notities, eigenaarsinformatie, een handmatige reservelocatie, een afwijkende batterijchemie en een afwijkende stroombron (Automatisch leidt die af uit de naam), allemaal opgeslagen op de server.
- **Node watch:** volg deze node op stilte, een bijna lege batterij of een zwakker signaal (zie **Node watch** hieronder).
- **Radioplaatsing:** Auto, Vastzetten (altijd op de radio houden) of Alleen app (nooit op de radio zetten).
- **Telemetrie delen:** wat je radio deelt als dit contact om telemetrie vraagt.
- **Contactlink:** een `meshcore://`-link tonen of kopiëren.
- **Naam opzoeken via analyzer** voor contacten die alleen bij publieke sleutel bekend zijn. Alleen die sleutel wordt naar de site gestuurd.
- Opzoeklinks voor ingestelde analyzers, **Trianguleren**, en het blokkeren van de sleutel of naam. De chatkop van een contact heeft dezelfde opzoekactie als pictogram, en de pakketdetails hebben **Afzender opzoeken op** een site wanneer het pakket een volledige afzendersleutel opleverde. Een geblokkeerd contact meldt dat bovenaan de contactinfo, met **Deblokkeren**.

Favoriete contacten blijven op de radio geladen, zodat de radio hun directe berichten kan bevestigen.

### Contactenoverzicht

**Bibliotheek > Contactenoverzicht** toont elk contact dat de app kent in een tabel: naam, type, publieke sleutel (ingekort, met een kopieerknop), laatst gehoord, eerst gehoord, hops (**Flood** als er geen route is opgeslagen), op radio (met **Vast** of **Alleen app**), favoriet, geblokkeerd en groepen. Zoek op naam, eigen naam of sleutel, filter op type, status en groep, en klik op een kolomkop om te sorteren; nog een klik draait de volgorde om. Op een telefoon worden de rijen kaarten met een menu **Sorteren op**. Een naam opent de contactinfo.

Geblokkeerde contacten staan niet in de zijbalk, de chatlijst en op de kaart, maar wel in deze tabel. **Geblokkeerd (aantal)** boven de tabel toont alleen die, met waarop elk geblokkeerd is (sleutel, naam of beide) en **Deblokkeren**. Een naam deblokkeren geldt ook voor ieder ander die die naam gebruikt. Geblokkeerde namen en sleutels die bij geen contact horen staan onder **Geblokkeerd en opruimen**; de geblokkeerde weergave linkt daarheen. **Groepen bewerken** hernoemt of verwijdert contactgroepen.

Vink contacten aan (het vakje in de kopregel selecteert alles wat getoond wordt) om ze in een keer aan te passen: **Favoriet**, **Geen favoriet**, **Blokkeren**, **Deblokkeren**, **Aan groep toevoegen...**, **Uit groep verwijderen...**, **Op radio...** (Automatisch, Vast, Alleen app) en **Verwijderen** (met dezelfde keuze als bij een enkel contact: alleen het contact, of alles over de node). Favoriet, op radio, blokkeren en verwijderen vragen eerst om bevestiging. Favorieten worden ook in de contactlijst van de radio geladen, Alleen app haalt contacten er bij de volgende sync af, en verwijderen haalt contacten die op de radio staan daar ook weg; dit zijn wijzigingen op je eigen radio, er gaat niets de lucht in. Een lange actie toont de voortgang, en contacten die mislukten staan in een lijst met de reden. Wil je een hele reeks contacten aanvinken, vink er dan een aan en Shift-klik op een andere: alles daartussen volgt.

**CSV** en **JSON** exporteren de aangevinkte contacten, of alles wat de filters tonen als er niets is aangevinkt: de velden van de tabel plus eigen naam, notities, eigenaar, sleutel van de eigenaar, posities en stroombron. Contacten hebben alleen publieke sleutels, dus er staat niets geheims in het bestand. In de CSV begint een tekst die een spreadsheet als formule kan lezen met een apostrof.

**Contact toevoegen** en **Link importeren** openen het venster Nieuw bericht op de contacttabbladen. **Geblokkeerd en opruimen** bevat de geblokkeerde sleutels en namen met **Deblokkeren**, het verwijderen in bulk op datum en het opzoeken van namen voor naamloze contacten.

### Eigen namen

Geef een contact een eigen naam met het potlood op de rij of naast de naam in de contactinfo. Die naam staat overal in de app (zijbalk, chat, contactinfo, Nodekaart, zoeken, meldingen), de naam die de node adverteert staat eronder als "Adverteert als ..." en blijft vindbaar, en adverts wijzigen hem nooit. **Geadverteerde naam gebruiken** haalt hem weg. Een eigen naam gaat nooit de lucht in: op een afzender klikken en antwoorden in een direct bericht vermelden de geadverteerde naam.

### Node watch

Node watch laat je weten wanneer een node die je belangrijk vindt stil valt, een bijna lege batterij heeft of met een zwakker signaal wordt gehoord. Het kijkt alleen naar gegevens die RTFM-EV al gehoord en opgeslagen heeft: het pingt niet, doet geen trace en vraagt een node nooit om status of telemetrie.

- Zet het per node aan met **Deze node volgen** in de kaart **Node watch** op de contactpagina. Elk contact kan gevolgd worden. Standaard wordt niets gevolgd, favorieten ook niet. Je kunt ook op de pagina **Volglijst** (Bewaking) een node toevoegen en een node bewerken of niet meer volgen.
- **Niet gehoord in**: de node is dit aantal uren niet gehoord (een advert, een bericht of een pakket dat hij naar ons doorstuurde). Standaard 24 uur voor repeaters en room servers en 72 uur voor andere types. Tijd waarin de radio niet verbonden was of de server uit stond telt niet mee. Wordt de node weer gehoord, dan krijg je een bericht dat hij terug is.
- **Batterij op of onder**: de nieuwste opgeslagen batterijmeting (telemetrie van een repeater of contact, of een SNMP-uitlezing die als telemetrie dient) is op of onder het percentage of de spanning, standaard 20% of 3,5 V. Laat een veld leeg om het niet te gebruiken. Het percentage volgt de batterijchemie van de node. Metingen ouder dan 7 dagen worden niet beoordeeld. De melding is voorbij zodra de batterij 5 punten en 0,1 V boven de drempels zit.
- **SNR-daling**: de mediaan-SNR van de pakketten die deze node in de laatste 24 uur naar ons doorstuurde ligt het ingestelde aantal dB (standaard 6) onder de mediaan van de 7 dagen daarvoor. Beide periodes hebben minstens het ingestelde aantal ontvangsten nodig (standaard 20). Alleen voor repeaters en room servers waarvan geen andere bekende repeater dezelfde prefix heeft. De melding is voorbij zodra de daling 2 dB kleiner is dan de drempel.

De server controleert elke 5 minuten, ook als er geen browser open is. Een toestand geeft één melding en blijft open tot hij voorbij is; dezelfde toestand die binnen 6 uur opnieuw optreedt wordt opgeslagen zonder push of maatjesregel. Meldingen gaan naar Web Push (aan of uit onder **Instellingen > Meldingen en geluid > Node watch**; de tekst is in de taal van de browser die de app het laatst opende) en naar het bureaubladmaatje (**Gevolgde nodes en routes** onder **Vertel me over**). De pagina **Volglijst** toont de gevolgde nodes met hun toestand en de recente meldingen.

### Routing-override

Klik op het routelabel naast de naam van een contact (bijvoorbeeld het aantal hops of "flood") om **Routing-override** te openen. Je kunt flood forceren, direct forceren, of een expliciet pad invullen met door komma's gescheiden hop-ID's van 1, 2 of 3 bytes. Wis de override om terug te gaan naar de geleerde route. De laatste poging van een onbevestigd direct bericht gaat altijd als flood.

De radio kan je override vervangen door een nieuwe route als het contact een pad terugstuurt. Op de contactpagina, onder **Routering**:

- **Deze route behouden** schrijft de override terug naar de radio als dat is gebeurd, en na de flood-poging van een direct bericht. Er is een routing-override voor nodig. Het gebeurt hooguit één keer per minuut per contact, en alleen als de radio verbonden is en het contact in zijn tabel heeft. Er wordt niets uitgezonden. Als je de override wist, gaat het uit.
- De regels eronder tonen wanneer de radio de route verving, wanneer hij is teruggeschreven en waar de route vandaan kwam: door jou ingesteld, een antwoord van dit contact, een padontdekking, of onbekend als dat niet is vastgelegd.
- **Route vergeten** wist de route op de radio, je override en de geleerde route. Het volgende bericht gaat via flood en het antwoord levert een nieuwe route op. Dat is iets anders dan flood forceren, want dat blijft aan. De radio moet verbonden zijn.

### Repeaters

Als je een repeater opent, zie je een inlogformulier: log in met het wachtwoord of als gast. Het dashboard heeft daarna panelen voor Node-info, Telemetrie, Radio-instellingen (met advertintervallen), LPP-sensoren, Buren, ACL, Regio's en Eigenaarsinfo, plus Acties (Zero-hop-advertentie, Flood-advertentie, Klok synchroniseren, Herstarten), een Console met CLI-toegang, telemetriegeschiedenis en een paneel Geschiedenis dat laat zien wat er tussen opgeslagen momentopnamen veranderd is. Terwijl je in de Console typt, verschijnen passende commando's met hun parameters en een korte beschrijving (in het Engels): de standaard MeshCore-commando's en die van de DMC-firmware, gemarkeerd met "(DMC)" of "(DMC observer)": Tab vult het eerste in, met de pijltjestoetsen en Enter kies je een ander, Escape verbergt de lijst. Een suggestie vult alleen het invoerveld; er wordt niets verzonden tot je op Verzenden drukt. Commando's met "serial only" werken niet via de radio. De Console verstuurt een regel precies zoals getypt, ook spaties vooraan en een lege regel; dat heeft `region load` van de firmware nodig. Bij een regel die met een spatie begint, verschijnen geen suggesties. **Alles laden** haalt alle panelen na elkaar op. De sensorknoppen in de telemetriegeschiedenis (zoals Voltage Ch1) tonen ook wat de repeater via live telemetrie-push stuurde (firmware 1.19 of nieuwer) en losse LPP-sensormetingen; spanning, ruisvloer, pakketten en de andere statusknoppen tonen alleen statusmomentopnamen.

Na een bevestigde login blijft het dashboard open als je de pagina in hetzelfde tabblad herlaadt. De app onthoudt alleen dat dit tabblad met de verbonden radio is ingelogd, niet het wachtwoord. De panelen beginnen leeg en er wordt niets verzonden tot je erom vraagt. Antwoordt de repeater niet meer, druk dan op **Opnieuw inloggen** om het inlogformulier terug te krijgen. Een niet-bevestigde login, een andere radio of een nieuw tabblad begint bij het formulier. Sensordashboards werken hetzelfde; room servers vragen na herladen nog steeds om in te loggen.

Met Instellingen bewerken wijzig je één repeaterinstelling tegelijk: je past aan, bevestigt het exacte CLI-commando, het wordt via RF verstuurd en de waarde wordt teruggelezen ter controle. Voor het wijzigen van frequentie, bandbreedte, spreading factor of coding rate moet je eerst de naam van de repeater typen, omdat een verkeerde waarde hem uit de lucht kan halen. De groep Observer-firmware (SNMP-agent aan/uit) werkt alleen op DMC observer- en agessaman observer-firmware: gebruik eerst de eigen knop Lezen en herstart de repeater na een wijziging.

Repeaters en roomservers met observer-firmware kun je ook via je netwerk uitlezen. Op de contactpagina vraagt de kaart **SNMP (LAN)** om het IP-adres, de poort en de community van de node; met **Nu uitlezen** zie je daarna radio-, MQTT-, geheugen- en wifi-waarden zonder RF te gebruiken. SNMP moet op de node aan staan (groep Observer-firmware in Instellingen bewerken, daarna herstarten) en de server moet de node via UDP kunnen bereiken. Zet **Volgens schema uitlezen** aan om de server de node om de paar minuten te laten uitlezen en de resultaten te bewaren; de kaart toont dan een historiegrafiek voor de gekozen waarde en periode. Als de Home Assistant-integratie de repeater volgt, verschijnen de waarden daar ook als SNMP-sensoren. **Adres aan node vragen** stuurt één commando via RF om het IP op te vragen en vereist een admin-login. De pagina **SNMP** onder Hulpmiddelen toont alle nodes met SNMP naast elkaar.

Companions met meshcomod-firmware hebben dezelfde kaart. Zet de agent aan met `set snmp on` op de opdrachtregel van de companion, zoek het adres op met `get wifi.ip` en vul dat IP-adres of die hostnaam in op de kaart: een companion kan er niet via RF om gevraagd worden. Zijn pagina toont ook de verbonden clients, contacten en kanalen en wat zijn ontvangstfilter voor je verborg. Je eigen verbonden radio is ook een companion-contact en kan dus op dezelfde manier worden toegevoegd.

### Roomservers

Ook roomservers hebben een login met wachtwoord of als gast, met telemetrie, ACL, sensordata, een CLI-console en een geschiedenis van ACL-wijzigingen.

Een roomserver stuurt je de berichten die nieuwer zijn dan wat je radio al heeft ontvangen. **Nu synchroniseren** logt opnieuw in om daarom te vragen. Ontbreken er daarna nog berichten (bijvoorbeeld na een herstart van de radio, of nadat er veel berichten tegelijk binnenkwamen), open dan **Tools tonen** en gebruik **Geschiedenis opnieuw ophalen**. Daarmee stuurt de roomserver elk bericht dat hij nog bewaart opnieuw, maximaal 32. Berichten die je al hebt komen niet dubbel, en je eigen berichten worden niet teruggestuurd. Je moet een tweede keer klikken om te bevestigen, omdat het de zendtijd van al die berichten kost; de berichten komen de komende minuten binnen.

Springt de klok van een roomserver terug (vaak na een herstart zonder kloksynchronisatie), dan tellen zijn nieuwe berichten als ouder dan wat je al hebt en komt er niets nieuws binnen. Het gesprek en de contactpagina van de room tonen dan **De klok van deze room is teruggesprongen**: dat verschijnt als de nieuwste advert van de room, gehoord na je laatste bericht eruit, een tijd draagt die meer dan 5 minuten vóór dat bericht ligt. Hiervoor wordt niets verstuurd, dus er is eerst zo'n advert nodig. De melding heeft **Geschiedenis opnieuw ophalen** (met dezelfde tweede klik) en **Negeren**, dat de melding voor die room verbergt tot je nieuwste bericht eruit verandert. De app haalt nooit uit zichzelf opnieuw op. De melding verdwijnt als de klok van de room weer voorbij dat bericht is, of na een bevestigde keer opnieuw ophalen. Start de server opnieuw voordat de room een nieuw bericht heeft gestuurd, dan kan de melding terugkomen.

### Telemetrie

- Bij een contact dat geen repeater is, haalt **Aanvragen** op verzoek de sensorwaarden op, met grafieken van de geschiedenis.
- Onder **Instellingen > Contacten en kanalen** kun je repeaters en maximaal 8 andere contacten volgen voor geplande verzameling. Om het meshverkeer te beperken, delen alle gevolgde nodes een maximum van 24 controles per dag. Meer gevolgde nodes betekent dus een langer interval.

### Klokken van nodes

Elk advert bevat de tijd van de node die het verstuurde. De contactinfo toont dat als **Klok**: **Loopt gelijk** (binnen 2 minuten van deze server), of hoeveel de node voor- of achterloopt. Een node waarvan de klok nooit is gezet, loopt jaren achter. Er wordt niets verstuurd om dit te meten; de waarde is zo oud als het laatst gehoorde advert, en alleen adverts die sinds de installatie van deze versie zijn gehoord tellen mee.

Een advert telt alleen als de tijd erin nieuwer is dan die van de nieuwste advert die al van die node is overgenomen, net als in de firmware. Een oudere verandert niets: niet de naam, het type, de positie, laatst gehoord of de paden. Een node waarvan de klok is teruggezet (bijvoorbeeld na een herstart) wordt daarom overgeslagen tot de klok de opgeslagen tijd voorbij is. De contactinfo toont dan **Adverts van deze node worden overgeslagen** met beide tijden. **Adverts weer accepteren** vergeet de opgeslagen tijd, zodat de volgende advert wordt overgenomen. Er wordt niets voor verstuurd. Een opgeslagen tijd die meer dan een dag voorloopt op de klok van deze server (een node waarvan de klok een tijd voorliep en is rechtgezet) herstelt zichzelf: de volgende advert van die node met een tijd binnen een dag van de klok van deze server wordt overgenomen, zolang de nodes die de laatste tijd gehoord zijn ongeveer dezelfde tijd dragen als deze server.

Bij een gevolgde repeater staat in het paneel met de telemetriegeschiedenis **Zet de klok van deze repeater gelijk als die achterloopt**. Staat dat aan, dan controleert elke telemetrieronde die de repeater bereikt zijn nieuwste advert, en gaat er één tijdcommando over de radio als de klok meer dan 2 minuten achterloopt. Er gelden twee beveiligingen. Het commando gaat hooguit één keer per nieuw advert, en alleen als de meeste nodes die de afgelopen dag zijn gehoord (minstens 5) het eens zijn met de klok van deze server, zodat een verkeerde serverklok niet in repeaters terechtkomt. De repeaterfirmware zet een klok nooit terug: een repeater die voorloopt wordt met rust gelaten en alleen in het serverlog vermeld. Je radio heeft beheerrechten op de repeater nodig (log één keer in met het beheerwachtwoord).

### Paden

- **Padontdekking** (chatkop) verstuurt een gerouteerde test, toont het heen- en terugpad en slaat de geleerde route op.
- **Directe Trace** verstuurt een trace naar een contact en toont de SNR heen en terug.
- Beide versturen iets via RF en hebben de volledige sleutel van het contact nodig.

<!-- id: map -->

## Kaart

Open **Nodekaart** via Hulpmiddelen. De kaart toont nodes met een geadverteerde of handmatige locatie. Open je de kaart vanuit een contact, de kaartknop in Meshgezondheid of een `#map/focus/...`-link, dan centreert hij op die node.

### Bediening

Bovenaan de kaart staat het **zoekveld**, met de filters die aan staan als labels eronder: **x** op een label zet dat filter terug, **Alles herstellen** zet ze allemaal terug, en een klik op het label opent **Filters**. Links staan vier knoppen: **Lagen**, **Filters** (met het aantal actieve filters), **Kaartinstellingen** en **Hulpmiddelen**, en linksonder **Legenda**. In een laag venster gaan de knoppen verder in een tweede kolom. Rechts staan inzoomen en uitzoomen, het kompas (zet noorden en kanteling terug), **3D-weergave** (kaart kantelen en draaien) en **Startweergave** (het thuispunt uit Instellingen > Kaart en locatie, anders alle nodes). Op een desktop opent een paneel naast de knoppen en sluit het met de sluitknop, Escape of een klik op de kaart; de kaart verschuiven laat het open.

Het adres van de kaartpagina bevat de weergave (midden, zoom, draaiing, kanteling), de achtergrondkaart, het tijdvenster en de verborgen rollen, zodat herladen dezelfde kaart opent en je het adres als bladwijzer kunt bewaren. **Kaartlink kopiëren** in **Hulpmiddelen** kopieert dat adres met de lagen die aan staan, om te sturen naar iemand die deze installatie gebruikt; de link bevat de kaartpositie, dus deel hem niet waar je positie privé moet blijven. De instellingen uit een link gelden voor dat bezoek en vervangen je eigen opgeslagen keuzes pas als je iets wijzigt. De andere kaartinstellingen blijven in deze browser.

Op een telefoon of tablet openen de panelen vanuit een balk onderaan de kaart als blad over de halve hoogte, zodat de kaart erboven zichtbaar en bruikbaar blijft. Sleep de greep omhoog (of druk erop) voor een hoger blad, omlaag om het kleiner te maken of te sluiten. Zoeken is het vergrootglas linksboven, **Hulpmiddelen** de moersleutel rechtsboven; zoomen gaat met twee vingers, en de legenda staat onderaan het blad **Lagen**.

- **Lagen:** achtergrondkaart (**Automatisch**, de standaard, is Nova donker bij een donker thema en OpenFreeMap Positron bij een licht thema; of kies Nova donker, OpenFreeMap, OpenStreetMap, OpenTopoMap of een Esri-laag), labels (uit, naam of ID-tag), en een schakelaar per laag (zie hieronder). De knop (i) vertelt wat een laag doet; de pijl opent de eigen instellingen, zoals **Sporen**. Dichtgeklapte instellingen blijven dicht. De kleine kaarten elders in de app (contactinfo, paden, traces, dashboardkaarten) gebruiken de achtergrondkaart die hier gekozen is en hebben geen eigen Lagen-knop.
- **Filters:** **Tijdvenster** (een vaste of eigen tijdsperiode; nodes, gedeelde locaties, bakens, trackers, relay-signaal en verbindingen tonen wat erin gehoord is), **Gehoord door server** (alle, nooit-gehoord verbergen, of alleen nooit-gehoord), **Node-rollen**, **Stroombron** (de instelling op het contact, anders het stroomicoon in de nodenaam: ⚡/🔌 net, 🔋 accu, ☀️/🌞/🔆 of het woord "solar" voor zon, beide voor zon + accu, geen icoon is Onbekend; nodes met de naam "DTIS | ..." zijn zon + accu), **Hops** (alleen nodes waarvan de laatst gehoorde advert binnen een maximum aantal hops binnenkwam, Direct = door je radio zelf gehoord; nodes zonder gehoorde advert worden verborgen zolang er een limiet staat, en geraden locaties volgen het ook), **Nodes ontdekken** (alleen nodes die sinds het aanzetten in live pakketten gehoord zijn; werkt zolang **Pakketten visualiseren** aan staat, verstuurt niets) en **Nodes met foutieve locatie verbergen** (op 0,0 of meer dan 300 km van de dichtstbijzijnde node die ze hoorde). **Alles herstellen** bovenin het paneel zet alle filters terug.
- **Kaartinstellingen:** nodegrootte, gelijke nodegroottes, neon-nodes en een kleur per noderol; pakketboog-breedte en spoor vervagen na; lijndikte verbindingen; **3D-gebouwen in 3D-weergave** (gebouwen worden getekend zolang de 3D-weergave aan staat, vanaf zoom 12); en de schermbeveiliging.
- **Hulpmiddelen:** **Zichtlijn**, **Bereikverwachting**, **Kaartlink kopiëren**, **GPX exporteren** (de nodes die nu zichtbaar zijn, als waypoints) en **Volledig scherm**.
- **Legenda:** nodetypes en recentheid, pakkettypes en signaal zolang pakketten getoond worden, en een regel voor elke andere laag die aan staat (verbindingen, accu-badges, relay-ringen, geraden locaties, gedeelde locaties, bakens, trackers, analyzer-nodes, antennemasten).
- **Zoeken:** typ een deel van een naam of het begin van een sleutel en druk op Enter. Alle nodes met een locatie worden doorzocht, ook die een filter verbergt. Bij één treffer vliegt de kaart erheen; bij meer krijg je een lijst (tot 8) om uit te kiezen; bij geen enkele staat dat er. Een node die een filter verbergt staat in de lijst als **Verborgen door een filter, toch tonen**: kies hem en hij staat op de kaart tot je een andere node kiest.

De **lagen** staan uit tot je ze aanzet, en worden per browser onthouden (alle kaartinstellingen van een browser staan bij elkaar; instellingen die een oudere versie bewaarde worden de eerste keer dat de kaart opent overgenomen):

- **Pakketten visualiseren** (zie hieronder).
- **Verbindingen** tussen nodes, op basis van liveness, advertpaden of al het verkeer, met een betrouwbaarheidsniveau en een maximale afstand. Verbindingen uit advertpaden en verkeer volgen het tijdvenster van de kaart; geef ze een eigen venster door in de instellingen van Verbindingen **Zelfde als het tijdvenster van de kaart** uit te vinken. Er staat dan een chip **Verbindingen: ...** op de kaart, en de **x** daarop zet ze terug op het venster van de kaart. Klik op een verbinding en daarna op **Details** voor de geschiedenis van verkeer en signaal.
- **Telemetrie (accu/temp)**.
- **Gedeelde locaties:** spelden voor locaties die in chats gedeeld zijn. Klik erop om te zien wie hem deelde, en op **Openen in chat**.
- **Bakens:** posities, waypoints en routes van MeshCore TEAM en signalk-meshcore in kanalen die je volgt. De nieuwste positie van elke afzender is een speld met een icoon voor het soort afzender (boot, autonome radio of persoon), en waypoints dragen hun TEAM-type-icoon; zet **Sporen** aan om het spoor over het tijdvenster te tekenen. Klik op een speld voor batterijen, status en **Openen in chat**. Een contact dat zulke bakens stuurde krijgt ook een sectie **Bakengeschiedenis** in de contactinfo.
- **Verzenden in TEAM-formaat:** in een privékanaal kan **Share location > Kies op kaart** een MeshCore TEAM-waypoint invoegen in plaats van een locatiemarkering. **Instellingen > Koppelingen > MeshCore TEAM-baken** kan de positie van deze radio als TEAM-baken op één privékanaal verzenden met een vast interval. Dit staat standaard uit en zendt elke keer via de radio. Stel **Vaartuigtype** in bij de contactinfo om een boot een eigen kaarticoon te geven.
- **Trackers:** ATAK-gebruikers met de ATAK-plugin voor MeshCore (TAK-MESHCORE) en snelle GPS-bakens van MeshCore SAR. ATAK-gebruikers krijgen hun teamkleur; zet **Sporen** aan voor hun tracks, en kaartobjecten die ze delen verschijnen als paarse stippen. Voeg voor ATAK eerst het kanaal `ATAK_DATA` toe met sleutel `A3741E6A529CCF31D04B89FE1763B82D`; als de ATAK-gebruikers in de plugin een versleutelingswachtwoord instellen, is hun verkeer niet te lezen, en de Trackers-sectie toont hoeveel berichten dat waren. Hun GeoChat-berichten verschijnen in dat kanaal. MeshCore SAR `S:`-markeringen worden locatiekaarten in de chat en staan op **Gedeelde locaties**. Een contact dat SAR-bakens stuurde krijgt een sectie **MeshCore SAR-posities** in de contactinfo.
- **Companion-brug:** de MeshCore-app kan via TCP met RTFM-EV verbinden alsof het je radio is: hij ziet je contacten, kanalen en nieuwe berichten en RTFM-EV voert zijn opdrachten uit: berichten, adverts, inloggen, telemetrie, CLI, contacten en kanalen wijzigen (dat verandert ook de lijsten van RTFM-EV), radio-instellingen, sleutel exporteren en importeren, herstarten en fabrieksreset. Er is geen wachtwoord, gebruik het dus alleen op een vertrouwd netwerk. De beheerder van de server zet dit aan (een omgevingsvariabele, zie README_ADVANCED); **Instellingen > Koppelingen > Companion-brug** laat zien of het draait en welke apps verbonden zijn.
- **TAK Stream:** de server kan ATAK / WinTAK ook voeden met je nodes en trackers. De beheerder van de server zet dit aan (een omgevingsvariabele, zie README_ADVANCED); **Instellingen > Koppelingen > TAK Stream** laat zien of het draait.
- **Geraden locaties:** geschatte posities voor nodes zonder locatie, geplaatst bij de gelokaliseerde repeater(s) in hun advertentiepaden of, als ze direct gehoord zijn, bij je eigen radio; als holle markeringen op elk zoomniveau, met labels volgens de kaartinstelling Labels. Ze gebruiken altijd nodes die de laatste 24 uur gehoord zijn, niet het tijdvenster. Worden nooit opgeslagen of verstuurd.
- **Relay-signaal:** ringen rond relays die flood-pakketten aan je radio doorgaven, gekleurd naar gemiddelde SNR.

**Analyzer-nodes** toont nodes uit een externe nodelijst. Die lijst wordt alleen gevuld als **Externe analyzer-node-laag** is aangezet en gesynchroniseerd in Instellingen > Kaart en locatie. **Nodebron** kiest waar die vandaan komt:

- **MeshCore-kaart (standaard):** alle nodes van map.meshcore.io, wereldwijd. De lijst is groot: ongeveer 20 MB download en 60 MB uitgepakt per sync, en de server heeft tijdens het importeren enkele honderden MB geheugen nodig.
- **Analyzer (eigen URL):** de nodelijst van een MeshCore Analyzer. Vul **URL van de nodelijst van de analyzer** in (meestal het adres van de analyzer dat eindigt op `/api/nodes`).

De regel onder de instellingen zegt waar de nodes in de cache vandaan komen. Een andere bron kiezen verandert de cache pas bij de volgende sync (**Nu synchroniseren**, of het automatische interval). **Terugzetten naar standaard** gaat terug naar de MeshCore-kaart.

### Knoppen in de MCEU-thema's

Met **MCEU Light** of **MCEU Dark** staan dezelfde knoppen op een andere plek. Bovenaan de kaart loopt een rij **chips**: eerst de ronde knop **zoeken**, dan **Nodes**, **Verbindingen**, **Live pakketten** en **Relay-signaal**, een scheidingslijn en daarna de andere lagen. **Posities** staat voor gedeelde locaties, bakens en trackers samen. Een klik op een chip zet de laag aan (gekleurd, met een vinkje) of uit. Het pijltje in de chip opent een **paneel met de opties**, met een legenda en, als er filters aan staan, hun aantal met **Wissen**. Sluit die met Escape, een tweede klik op het pijltje of een klik op de kaart. Is de rij breder dan de kaart, sleep hem dan opzij of gebruik de pijlen aan de uiteinden.

- **Nodes** bevat alles uit **Filters**, plus telemetrielabels, geraden locaties en analyzer-nodes. Zet je **Nodes** uit, dan verdwijnen alle noderollen; zet je het weer aan, dan komen de rollen terug die je had. Het getal op de chip is het aantal actieve filters.
- Het ronde **tandwiel** aan het eind van de rij opent de kaartinstellingen: achtergrondkaart, labels, grootte en kleuren van nodes, lijndiktes, 3D-gebouwen, screensaver en de hele **Legenda**.
- De knoppen rechtsonder zijn **Kaart delen** (kaartlink kopiëren, GPX exporteren), het kompas (alleen als de kaart gedraaid is), **3D-weergave**, **Startweergave**, **Volledig scherm** en zoomen. Op een telefoon ontbreken de zoomknoppen.
- Op een telefoon is er geen balk onderaan: de opties openen over de kaart, onder de rij.
- Een klik op een node opent linksonder een **paneel** in plaats van een pop-up bij de node, op een telefoon langs de onderrand van de kaart. Ingeklapt is het één rij: de kleur van het nodetype, de naam, wanneer hij gehoord is, **Details** en sluiten. Klik op de rij om het uit te klappen: je ziet dan dezelfde gegevens en knoppen als in de pop-up van de andere thema's, met **Gesprek openen** voor een repeater of sensor. De kaart onthoudt of je het open of ingeklapt liet. Klik op een andere node om te wisselen; Escape, het kruisje of een klik op de lege kaart sluit het paneel. Verbindingen, gedeelde locaties en de andere markeringen houden hun pop-up.

Je keuzes zijn dezelfde als in de andere thema's, dus een laag of filter blijft staan als je van thema wisselt.

### Pakketten visualiseren

Zet **Pakketten visualiseren** aan om pakketten als geanimeerde bogen en pulsen over de kaart te zien gaan. Met een afspeelbalk kun je afspelen, pauzeren, de snelheid wijzigen, zoeken en terugkeren naar live. De instellingen in **Lagen** regelen pulsen, gloed, afvlakking en **Geigergeluid**; boogbreedte en spoor vervagen staan in **Kaartinstellingen**. Op een telefoon gebruikt de balk twee rijen. **Nodes ontdekken** in **Filters** toont alleen nodes die sinds het aanzetten in live pakketten gehoord zijn; het verstuurt niets.

### Startweergave en pop-ups

**Instellingen > Kaart en locatie** bepaalt waar de kaart opent: alle nodes in beeld, een vaste thuislocatie met zoomniveau, of je laatste positie. Klik op een node voor details, telemetrie, een link om het gesprek te openen, en knoppen voor **Bericht** (of **Room openen**), **Details** en **Eigenaar berichten**. **Meer** bevat **Zichtlijn vanaf hier**, **Bereikverwachting vanaf hier** (opent Bereikverwachting met deze node als locatie), **Rondcirkelen** en **Overvliegen** (de schermbeveiliging, vanaf deze node) en **Trianguleren**.

### Zichtlijn

**Zichtlijn** (in **Hulpmiddelen** op de kaart) laat zien of twee punten elkaar over het terrein kunnen zien. Klik op de kaart of een node voor punt **A**, daarna voor punt **B**. Sleep een speld om hem te verplaatsen; een derde klik begint opnieuw. **Zichtlijn vanaf hier** (onder **Meer** in een node-pop-up) begint met die node als A. Dezelfde weergave opent vanuit de contactinfo (**Zichtlijn naar mij**, van de positie van je radio naar het contact) en vanuit de route in het padoverzicht van een bericht (**Zichtlijn** bij een hop, vanaf de node ervoor).

Stel aan beide kanten de antennehoogte boven de grond in (standaard 2 m) en de frequentie (standaard die van je radio). De grafiek toont de grond met de aardkromming erbij (k = 4/3), de rechte lijn tussen de antennes, de eerste Fresnelzone en de 60 %-lijn ervan. Het oordeel is **Vrij** als over het hele pad minstens 60 % van de eerste Fresnelzone vrij is, **Fresnelzone gehinderd** als de lijn zelf vrij is maar minder dan 60 % van de zone, en **Geblokkeerd** als de grond boven de lijn uitkomt. Het noemt het slechtste punt met de afstand vanaf A en hoe ver de grond boven of onder de lijn ligt, en toont de afstand en het vrije-ruimteverlies. Een pad korter dan vier hoogtepixels van de gebruikte bron (ongeveer 93 m met het wereldwijde terrein, een paar meter met AHN), of korter dan tien golflengtes van het radiosignaal (ongeveer 3,4 m op 869 MHz), toont **Te kort om te controleren** in plaats van een oordeel: de hoogtegegevens en de Fresnelformules zeggen op die schaal niets. **Delen** (in het paneel van het kaartgereedschap en in het zichtlijnvenster dat opent vanuit een contact of een hop) maakt een afbeelding van het resultaat: beide kanten, het oordeel, de afstand, het vrije-ruimteverlies, de antennehoogtes en frequentie, de grafiek met legenda en de opmerkingen eronder. **Mijn positie verbergen** laat de coördinaten weg en houdt de nodenamen.

Beperkingen: de hoogte is kale grond uit een digitaal hoogtemodel, gelezen op ongeveer 24 m per pixel in Nederland (grover bij lange paden), zonder gebouwen of bomen, dus een vrij resultaat is geen belofte van een werkende verbinding. Nodeposities zijn zoals geadverteerd. De hoogtetegels komen van internet (AWS Open Data-terreintegels, dezelfde bron als de 3D-weergave van Wardrive), dus die server ziet welk gebied je bekijkt. Er wordt niets via de radio verzonden.

**Instellingen > Kaart en locatie > Hoogte voor zichtlijn** kiest een andere bron: **AHN maaiveld** (kale grond op 0,5 m, Nederland), **AHN oppervlak** (0,5 m met gebouwen en bomen), **AHN maaiveld + 3D BAG-gebouwen** (kale grond plus elk gebouw dat het pad kruist, op het hoogste dakpunt; geen bomen) of **Eigen tegelserver** (een XYZ-URL met {z}, {x} en {y}, terrarium of Mapbox Terrain-RGB, tot de zoom die je instelt; de server moet CORS toestaan). AHN komt van PDOK en 3D BAG van 3dbag.nl; je browser haalt ze op, dus die servers zien welk gebied je bekijkt. In het buitenland en op water heeft AHN geen gegevens: die punten gebruiken het wereldwijde terrein, en de opmerkingen onder de grafiek zeggen hoeveel. Met AHN tellen de antennehoogtes vanaf de kale grond bij elke node; met het oppervlaktemodel of 3D BAG telt het eigen gebouw van de node als obstakel, dus vul de echte antennehoogte boven de grond in.

### Bereikverwachting

**Bereikverwachting** (in **Hulpmiddelen** op de kaart, naast Zichtlijn) toont als laag op de kaart waar een node op één locatie gehoord zou kunnen worden. Klik op de kaart of een node om de locatie te kiezen, zoek een node op naam, gebruik **Mijn radio** of vul coördinaten in (breedtegraad, lengtegraad). Sleep de speld om hem te verplaatsen. Dit hulpmiddel en Zichtlijn zetten elkaar uit. De info van een contact met een bekende positie heeft **Bereikverwachting vanaf hier** onder de locatie; die opent de Node Map in een nieuw tabblad met de verwachting op die positie.

Stel de **antenne locatie boven grond** en de **ontvanger boven grond** in (elke plek wordt op die hoogte bekeken), de radio-instellingen (standaard die van je radio; **Voorinstelling** vult ze uit de lijst met voorinstellingen), het **zendvermogen**, de antenneversterkingen (standaard 0 dBi, zodat de verwachting niet te mooi uitvalt: vul je eigen antennes in) en kabelverliezen, en de **straal** (5, 10, 25 of 50 km). Het paneel toont de grondhoogte op de locatie.

Voor elke plek binnen de straal leest het hulpmiddel het terrein op de lijn vanaf de locatie, verlaagt het voor de kromming van de aarde (k = 4/3) en telt het vrije-ruimteverlies en het verlies door buiging over het terrein op (één gelijkwaardige mesrand, ITU-R P.526). Het resultaat wordt vergeleken met wat je instellingen nog kunnen ontvangen: ongeveer -130 dBm bij SF8 en 62,5 kHz. Het verschil is de marge, getekend in drie banden: **Goed** (10 dB en meer), **Redelijk** (5 tot 10 dB) en **Zwak** (0 tot 5 dB); buiten bereik wordt niet getekend. Eerst verschijnt een snelle voorvertoning, die daarna wordt verfijnd; **Annuleren** stopt een berekening. Vermogen, versterking, kabelverlies, spreading factor of bandbreedte wijzigen kleurt de kaart alleen opnieuw; de locatie, een hoogte, de frequentie of de straal wijzigen rekent opnieuw. Coding rate verandert de verwachting niet.

Onder de legenda: hoeveel van het gebied binnen bereik is, het verste punt binnen bereik en de bekende nodes binnen de straal met hun marge. **Opgeslagen studies** bewaart de instellingen (niet de kaart) onder een naam in deze browser; **Laden** en **Verwijderen** staan ernaast. **Delen als afbeelding** maakt een plaatje met de banden, de legenda en de instellingen; met **Mijn positie verbergen** zonder ondergrond, coördinaten en naam van de locatie.

**Hoe goed klopt deze verwachting hier** vergelijkt de verwachting met wat deze app gemeten heeft, als de locatie op een bekende node staat (gekozen via een node, of **Mijn radio**): de directe verbindingen van die node met een gemeten RSSI naar een node met locatie binnen de straal, en, met de Wardrive-plugin aan, Wardrive-ontvangsten die rechtstreeks van die node gehoord zijn (gemiddeld per cel van de verwachting), beide uit de afgelopen 30 dagen. Het toont hoeveel verbindingen of plekken vergeleken zijn, gemiddeld het verwachte min het gemeten niveau (een plus betekent dat de verwachting hier te optimistisch is) met de spreiding, en hoeveel echt gehoorde verbindingen of plekken volgens de verwachting buiten bereik liggen. Met minder dan 5 zegt het dat dat te weinig is om te beoordelen. Het wordt nooit op de kaart toegepast. Het zendvermogen, de versterking en de hoogtes in het paneel gelden voor beide richtingen, en verbindingen die nooit werkten staan niet in de gegevens. In de lijst met bekende nodes toont een node met een gemeten directe verbinding naar de locatie ook de gemeten RSSI en SNR (of de SNR uit de burenlijst van een repeater) en het verwachte niveau. **Gebruik de gemeten ruisvloer van mijn radio** zet de mediaan van de ruisvloer die je radio de afgelopen 24 uur gemeten heeft in de plaats van de thermische ruisvloer waar die hoger is; dat verlaagt de gevoeligheid en dus het bereik. Standaard staat het uit. Het is de ruis bij je eigen radio: juist voor wat je radio op zijn eigen plek hoort, voor elke andere locatie een schatting.

Beperkingen: dit is een theoretische verwachting op basis van alleen het terrein, zonder gebouwen, bomen, ruis of andere radio's, voor één hop vanaf de locatie; een goede plek kan tegenvallen en een plek buiten bereik kan werken. De terreintegels komen van internet (AWS Open Data, of je eigen tegelserver uit **Hoogte voor zichtlijn**), dus die host ziet welk gebied je bekijkt. Zonder terreingegevens zegt het hulpmiddel dat en tekent het niets. Alles wordt in je browser berekend en er wordt niets via de radio verzonden.

**Terrein**: **Terreintegels** (wereldwijd, ongeveer 24 m per cel, zonder gebouwen of bomen) of, alleen in Nederland, **Nederland: gebouwen en bomen**. Dat laatste leest het AHN-hoogtemodel van PDOK op 2 tot 5 m per cel (2 m tot een straal van 2 km, 5 m bij 5 km; straal 1, 2 of 5 km): gebouwen en bomen houden het signaal tegen, ontvangers staan op het maaiveld en de antenne van de locatie telt vanaf het maaiveld. Water heeft geen AHN-gegevens en krijgt de terreintegels. Buiten Nederland staat de keuze uit; een locatie zonder AHN-gegevens krijgt een melding in plaats van een kaart. Ontvangers tellen als buiten: muren en verlies binnenshuis bij de ontvanger zitten er niet in. Staat de antenne van de locatie lager dan het oppervlak op zijn eigen punt, dan vraagt het hulpmiddel één keer aan 3D BAG welk gebouw daar staat. Onder het dak van een gebouw (binnen één cel, 2 tot 5 m, van de omtrek) telt hij als binnen: dat gebouw is geen obstakel, en elk punt krijgt in plaats daarvan verlies door de gevel (de mediaan van ITU-R P.2109 voor een traditioneel gebouw, ongeveer 14 dB bij 869 MHz). Anders telt hij als onder bomen: geen gebouwverlies, de bomen rond de locatie zijn geen obstakel, en elke richting krijgt vegetatieverlies voor de meters eronder (ITU-R P.833: ongeveer 1 dB voor één kruin, hooguit 25 dB diep in een bos, bij 869 MHz; typische waarden, echte bomen verschillen sterk). Een bouwwerk dat 3D BAG niet kent telt ook als bomen, net als een huis dat tegen de bomen rond de locatie aan staat. Het paneel meldt onder de locatie welk geval gold. Geeft 3D BAG geen antwoord, dan telt de locatie als binnen en meldt het paneel dat de gebouwcontrole niet beschikbaar was, met **Opnieuw proberen**. Gebruik de dakkeuze voor een antenne op het dak. Alleen buiging over daken zit erin, geen signaal door straten of reflecties tegen muren, dus met de antenne onder de daken eromheen valt de verwachting aan de lage kant uit. De hosts die het bekeken gebied zien zijn PDOK (de hoogtes van de cirkel), de host van de terreintegels (voor water) en 3D BAG (alleen een locatie onder het oppervlak, en de dakkeuze). Het blijft een theoretisch model: vergelijk het met je eigen verbindingen onder **Hoe goed klopt deze verwachting hier**.

**Dak (Nederland)**: **Dak kiezen** zoekt het gebouw op de locatie op in 3D BAG (het hoogste dakpunt) en het maaiveld in AHN, en zet de antenne van de locatie op dak plus **Mast boven het dak**. Zonder gebouw daar gebruikt het het AHN-oppervlak (een boom of ander bouwwerk), anders het maaiveld. Het paneel toont het dak, het maaiveld (meter boven NAP) en waar elk vandaan komt; onder de locatie staat ook de grondhoogte die de berekening gebruikte en de bron.

**Vergelijken**: **Bewaren om te vergelijken** bewaart de klare verwachting (tot drie, A tot C, elk met de radio-instellingen van dat moment). **Tonen op de kaart** wisselt tussen **Huidige**, elke bewaarde verwachting, **Verschil** (waar maar een van de twee bereikt en waar beide bereiken, met **Van** en **Naar** bij drie) en **Beste van** (de hoogste marge van allemaal, bijvoorbeeld voor een geplande tweede repeater). De oppervlaktes in km² staan eronder. Bewaarde verwachtingen verdwijnen als het hulpmiddel sluit.

**Exporteren en delen**: **GeoJSON** en **KML** slaan de banden die de kaart toont (of de vergelijkweergave) op als vlakken voor QGIS, geojson.io of Google Earth. **Link kopiëren** kopieert een link naar deze kaart die het hulpmiddel met dezelfde instellingen opent; die werkt alleen op deze RTFM-EV. **Parameters kopiëren** kopieert de instellingen als tekst die een andere RTFM-EV kan overnemen met **Parameters plakken** (een geplakte link werkt ook). De link en de parameters bevatten de positie van de locatie (niet de naam): deel ze alleen als dat goed is. Openen haalt de hoogtes van dat gebied opnieuw op bij dezelfde hosts.

<!-- id: tools -->

## Hulpmiddelen

De sectie Hulpmiddelen in de zijbalk bevat deze weergaven, gegroepeerd per taak: Chathulpmiddelen, Kaart, Bewaking, Pakkettools, Netwerk en apparatuur, Bescherming en Bibliotheek. Klik op een groepskop om de groep in te klappen; de zijbalk onthoudt dat. Met Zijbalk aanpassen kun je de groepen verplaatsen, hulpmiddelen binnen hun groep herschikken of hulpmiddelen verbergen. Het opdrachtenpalet (Ctrl+K) toont dezelfde pagina's onder dezelfde groepen, in dezelfde groepsvolgorde.

### Mijn node

Statistieken over je eigen radio: radiogegevens (frequentie, bandbreedte, model, firmware) en grafieken over een tijdsperiode naar keuze, van 20 minuten tot een jaar of een eigen periode. Er zijn grafieken voor pakketten en bytes, RSSI en SNR met de ruisvloer, **Zendtijdgebruik**, **Ontvangstfouten**, gehoorde nodes, buren, padhashbreedte, drukste kanalen, en de **Radar direct gehoord**, die nodes die op 0 hops gehoord zijn uitzet op richting en afstand. Grafieken zoom je in met het scrollwiel, verschuif je door te slepen en zet je terug met dubbelklikken. De kaart **Live signaal** zet de RSSI uit van elk pakket dat in de laatste 2, 5 of 15 minuten is gehoord, gekleurd per pakkettype, tegen de ruisvloer (stippellijn). De meters tonen het laatste pakket (met zijn SNR), de ruisvloer, het sterkste pakket in dat venster en de **Marge**: hoeveel het laatste pakket boven de ruisvloer lag. LoRa kan pakketten onder de ruisvloer nog decoderen, dus een negatieve marge betekent niet dat een pakket verloren ging.

Mijn node is het ingebouwde dashboard (bovenaan op de pagina Dashboards). Zolang je het niet wijzigt, toont het de onderdelen in de volgorde die hier beschreven staat. Met **Bewerken** verplaats, vergroot of verwijder je kaarten of voeg je andere toe; **...** > **Standaard herstellen** zet de oorspronkelijke indeling terug. Het tijdsbereik wordt in deze browser onthouden. Zie **Dashboards** hierboven.

De grafieken voor batterij, ruisvloer en zendtijd tonen de huidige radio plus de geschiedenis die hij heeft overgenomen van een radio die hij vervangen heeft. Is er meer dan één radio, of geschiedenis van voor de radio-registratie, dan verschijnt naast de tijdsperiode een keuzelijst **Radio**: **Huidige radio**, één bepaalde radio (met wat die radio overnam), of **Voor radio-registratie**.

### Meshgezondheid

Elk tabblad heeft een eigen adres (bijvoorbeeld `#mesh-health/loops`), zodat je een tabblad als bladwijzer kunt opslaan; gewoon `#mesh-health` opent het tabblad dat je het laatst gebruikte.

- **Adverts:** aantallen directe en flood-adverts per contact, een doorzoekbare contactentabel, grafieken van hops en hashmodus, een activiteitenheatmap, en waarschuwingen voor nodes die te vaak adverteren (alleen flood-adverts). De grafiek van de hashmodus markeert de breedte van **jouw radio**. Nodes die met minder bytes per hop zijn gehoord, staan eronder en krijgen in de tabel een waarschuwingsteken naast hun naam: hops op hun pakketten kunnen worden aangezien voor een andere node die met dezelfde bytes begint. Een node met onbekende breedte (alleen direct gehoord) wordt niet gemarkeerd, en er wordt niets gemarkeerd als de firmware van je radio de eigen breedte niet meldt. **Ontvangstlimieten** telt, sinds de app is gestart: nieuwe contacten uit adverts in het laatste uur tegenover de limiet per uur, nieuwe nodes die daardoor niet zijn toegevoegd, overgeslagen adverts (ouder dan de laatste, of dezelfde later nog eens), overgeslagen route-updates, en hoeveel nieuwe contacten wachten op het zoeken naar oude directe berichten.
- **Verzoeken:** verzoek- en antwoordverkeer dat deze node gehoord heeft.
- **Prefix-botsingen:** contacten die een publieke-sleutelprefix van 1, 2 of 3 bytes delen. Gedeelde prefixen maken hops dubbelzinnig.
- **Ontvangst per relay:** voor flood-pakketten die vaker dan eens gehoord zijn, welke relay elke kopie bracht en met welk signaal. De totalen en de tabel per relay beslaan het hele venster, zonder rijlimiet. De tabel per relay toont ook hoe vaak de kopie van een relay als eerste aankwam en hoeveel pakketten je alleen via die relay hoorde. Klap een relay open (het pijltje voor de naam) voor zijn activiteit en signaal door de tijd, pakkettypen, aantal hops en recente kopieën. De tabel per pakket bladert door opgeslagen kopieën; kies het aantal rijen per pagina eronder. Opgeslagen kopieën blijven standaard 2 dagen bewaard; daarvoor worden ze samengevat in een uurgeschiedenis per relay (standaard 365 dagen bewaard, **Relay-geschiedenis per uur** onder Databewaring), zodat vensters langer dan de opgeslagen kopieën nog totalen en grafieken per relay tonen.
- **Stroomuitval:** welke nodes online blijven als het stroomnet uitvalt, op basis van de stroombron van elke node (de instelling op het contact, anders het stroomicoon in de naam; DTIS-nodes zijn zon + accu). Accu- en zonnenodes blijven online; netgevoede en onbekende nodes vallen uit (onbekend telt als net). Toont het aandeel dat overleeft, de mix van stroombronnen, en de eilanden die de overlevende nodes vormen via gehoorde advert-padlinks (alleen tussen nodes met locatie), zodat je ziet waar de mesh zou opsplitsen. Kies repeaters + rooms of alle nodes, en hoe recent ze gehoord zijn. Klik op een kolomkop om de nodetabel te sorteren; de tabel wordt gepagineerd met dezelfde instelling **Max rijen tonen** als de Adverts-tabel, en na omlaag scrollen verschijnt een knop om naar boven te gaan.
- **Spam en bots:** statistieken over kanaalberichten die als spam, misvormd of duplicaat zijn gemarkeerd, en berichten van afzenders op een botlijst, voor de gekozen periode en eventueel één kanaal. De tegels tonen elk aantal en het aandeel in het kanaalverkeer. **Bots** telt berichten van afzenders die vandaag op een ingeschakelde botlijst staan; het aantal dat bij aankomst is gemarkeerd, ernaast, verandert niet als de lijsten veranderen. De grafiek toont het verloop als aantallen of als aandeel. **Veroorzakers** heeft drie tabellen (afzenders, kanalen, bronrepeaters) die sorteren met een klik op een kolomkop en als CSV te downloaden zijn; **Max rijen tonen** bepaalt hoeveel rijen een pagina toont (10, 25, 50, 100 of Alle), dezelfde instelling als bij Adverts en Stroomuitval. **Filters** laat zien wat Spam Guard deed met de berichten die het heeft beoordeeld (gestopt, zou gestopt zijn terwijl er niets werd tegengehouden, zoals in de modus Meekijken, doorgelaten, tegengehouden, schoon), welk soort blokkade ze ving, je eigen antwoorden Dit is spam en Geen spam, de oorzaak van misvormde berichten, en het aantal pakketten per OpenHop-regel. Uitkomsten worden vastgelegd vanaf de versie die dit tabblad toevoegde; oudere berichten tellen als zonder vastgelegde uitkomst. **Samenvatting kopiëren** zet een kort tekstrapport op het klembord en **JSON** downloadt het hele rapport. **Namen anonimiseren** vervangt afzendernamen, namen van privékanalen en zelfgeschreven OpenHop-regelnamen door codes, op de pagina en in elke export, zodat de cijfers gedeeld kunnen worden. Op dit tabblad wordt niets via de radio verzonden.
- **Pakkettypes:** ontvangen pakketten in de tijd, verdeeld naar payloadtype, route of padhashgrootte, met de andere twee als filter, als lijnen of gestapeld.
- **Firmware-updates:** meshcore_fuota-firmware-updateverkeer van directe buren, gegroepeerd per updatecampagne.
- **Lussen:** pakketten waarvan het pad hetzelfde relay-id meer dan eens bevat, gevonden in de kopieën die je radio opsloeg (dezelfde kopieën als bij Relay-ontvangst, standaard 2 dagen bewaard). Elk herhaald id krijgt een soort. **Lus**: het id is 2 bytes of langer en precies één bekende node heeft het. **Waarschijnlijk**: meerdere bekende nodes hebben het id, en er blijft er één over na het wegvallen van elke node met een locatie die verder dan de **Langste radiohop** van al zijn buren in het pad staat (een buur telt mee als precies één node met een locatie zijn id heeft). **Mogelijk**: een id van 1 byte, een id dat geen bekende node heeft, of meer dan één kandidaat over; het kunnen twee verschillende nodes zijn. Een pakket krijgt zijn sterkste soort. De pakkettabel markeert de herhaalde id's in het pad, bladert per 50 en filtert op soort; klik op het pakkettype om het opgeslagen pakket te openen. Daaronder telt **Pakketten met lus per node** elk pakket één keer per node; id's die bij geen node horen krijgen een eigen rij. **Kleinste hop-id** (standaard 2 bytes; id's van 1 byte zijn meestal ruis) en **Langste radiohop** (standaard 80 km) worden in deze browser bewaard. Alleen wat je eigen radio hoorde telt mee, en er wordt niets verzonden.
- **Scope-controle:** per repeater de regio's die hij zegt te floodden, naast de regio's van de gescopete (transport-flood) pakketten die je radio hem hoorde doorsturen. Een kopie telt voor de relay waarvan hij gehoord werd (de laatste hop) als die id 2 bytes of langer is en precies één bekende node hem heeft; de regio wordt benoemd uit **Bekende Regio's**. De lijst van een repeater is het laatste regio-antwoord dat je zelf hebt opgehaald: het **Regio's**-paneel op zijn dashboard, het `region`-commando in zijn Console, of **Regio's ontdekken**. De app bewaart dat antwoord, dus het blijft na een herstart; hij vraagt een repeater nooit uit zichzelf om zijn regio's. Markeringen: een opgegeven regio die nooit gehoord is (oranje), een gehoorde regio die hij niet opgeeft (rood, ook als hij hem als geblokkeerd opgeeft), en **Onbekende scope**, het deel van zijn kopieën waarvan de regio niet in Bekende Regio's staat. Een opgegeven naam die niet in Bekende Regio's staat kan niet in verkeer herkend worden en wordt gestippeld getoond in plaats van gemarkeerd. **Niet gehoord** betekent dat hij een lijst heeft maar geen kopie in het venster van hem kwam; relays die zonder opgeslagen lijst gehoord zijn staan achter **Toon ook**. Alleen wat je eigen radio hoorde telt, en er wordt niets verstuurd.
- **Route watch:** routes die je zelf opgeeft (twee of meer repeaters of room servers in volgorde), elk beoordeeld op de opgeslagen pakketpaden. Zie **Route watch** hieronder.
- **Link walk:** de waargenomen links van één node, node voor node te doorlopen. Zie **Link walk** hieronder.
- **Klokken:** hoe ver de klok van elke node afwijkt van deze server, uit de nieuwste advert van elke node van de afgelopen 7 dagen. Zie **Klokken** hieronder.
- **Trends:** verkeer door de tijd, de vroegere pagina Mesh-trends (`#mesh-trends` opent hem nog steeds). Zie **Trends** hieronder.

### Klokken

De afwijking is de tijd die een node in zijn advert zette, vergeleken met het moment waarop deze server hem hoorde. Binnen 2 minuten telt als **Gelijk**. Het tabblad toont de aantallen, een histogram van ver achter tot ver voor, je gevolgde repeaters (altijd in de lijst) en de andere nodes die niet gelijk lopen, grootste afwijking eerst. Klik op een kolom om te sorteren, op **Alleen repeaters** om te filteren, of op een rij om de contactpagina te openen. Het tabblad bekijken verzendt niets.

**Klokken synchroniseren...** is voor gevolgde repeaters die achterlopen of geen meting hebben. Eerst volgt een bevestiging, daarna logt het via de mesh om de beurt in op elke repeater, 5 seconden na elkaar, stuurt de huidige tijd en toont het resultaat per repeater. Het gebruikt het wachtwoord dat deze browser voor die repeater heeft onthouden, anders een leeg wachtwoord; een klok zetten vraagt beheerdersrechten. De klok van een repeater kan alleen vooruit, dus controleer of de tijd op je apparaat klopt. De afwijking in de lijst verandert pas als de repeater weer een advert stuurt.

### Route watch

Route watch laat je weten wanneer verkeer een route die je belangrijk vindt niet meer volgt. Een route is twee of meer relays (repeaters of room servers) in volgorde, bijvoorbeeld de hops van jouw plaats naar de volgende. Het leest alleen de pakketpaden die je radio al heeft opgeslagen (dezelfde kopieën als Ontvangst per relay en Lussen, standaard 2 dagen bewaard): het verstuurt nooit een trace, ping of padverkenning.

- Voeg een route toe onder **Mesh Health > Route watch** met **Route toevoegen**: kies elke relay op naam, of typ een publieke sleutel of een hex-prefix. **Route bewaken** in de padweergave van een bericht voegt de relays van dat pad toe, en **Route bewaken** op een linkpagina beide kanten van de link.
- Een pakket volgt de route als de relays van de route in die volgorde in zijn pad staan. Andere hops mogen ertussen zitten, tot **Max hops eerste tot laatste node** (standaard 8). Met **De omgekeerde volgorde telt ook** (standaard aan) telt de andere richting ook. Kopieën van één pakket tellen één keer.
- **Matchbreedte** (standaard 2 bytes): paden met smallere hop-id's tellen niet mee. Bij 1 byte delen veel relays een id, dus matches kunnen onjuist zijn.
- Het oordeel gaat over de laatste **Venster** uren (standaard 6, hooguit 24): **Gezond** bij minstens **Pakketten voor gezond** (standaard 5), **ruim** vanaf **Pakketten voor ruim** (standaard 15) en **krap** daaronder. Met minder pakketten is de route **Ongezond** als elke relay als hop in een opgeslagen pad is gezien, en **Geen dekking** als een ervan helemaal niet is gezien. Je radio is de enige waarnemer, dus een route buiten zijn bereik toont altijd Geen dekking.
- **Voorbeeld op opgeslagen gegevens** toont het resultaat voordat je opslaat, met de passende pakketten per dag.

Elke kaart toont een verkeerslicht, de aantallen, de relays (doorgestreept als ze niet in het venster gezien zijn), een strook van de laatste 30 dagen (UTC, de slechtste staat per dag) en de recente passende pakketten, die in de pakketweergave openen. De server controleert elke 5 minuten, ook als er geen browser open is. Een melding gaat alleen uit wanneer een route die gezond was ongezond wordt of dekking verliest, en er volgt een bericht wanneer hij weer gezond is; binnen 6 uur na de vorige melding opnieuw slecht wordt opgeslagen zonder push of buddy-regel. Een slechte staat wordt pas beoordeeld als de radio het hele venster heeft geluisterd, dus een herstart of storing zet niet elke route op rood. Meldingen gaan naar Web Push (de schakelaar staat in het tabblad Route watch) en naar de desktop buddy (**Gevolgde nodes en routes**). Als je de relays of getallen van een route wijzigt, begint het oordeel en de dagstrook opnieuw.

### Link walk

Link walk toont één node in het midden met de waargenomen links eromheen. Je opent het op twee plekken: het tabblad **Mesh Health > Link walk**, dat bij je eigen radio begint, en **Meer > Link walk vanaf hier** in de popup van een node op de nodekaart. Klik op een buur, in de tekening of in de lijst, om erheen te lopen. Het kruimelpad en **Terug** brengen je terug; **Zoek een node...** begint een nieuwe wandeling bij een andere node. De node staat in het adres, dus je kunt een stap als bladwijzer bewaren of delen.

Het is passief: het voegt alleen samen wat al is opgeslagen uit de laatste 30 dagen en verstuurt niets. De labels zeggen waar een link van bekend is:

- **hier gemeten:** je radio ontving de node rechtstreeks en mat het signaal.
- **getraceerd:** een trace die je eerder deed ging over de link en kwam terug. De SNR is het gemiddelde van wat beide kanten meldden.
- **burentabel:** een repeater meldde hem in een burenlijst die je eerder hebt opgehaald.
- **gehoorde relay:** de twee nodes stonden naast elkaar in het pad van een pakket of advert dat je ontving.
- **opgeslagen route:** de twee nodes staan naast elkaar in de route van een contact. Routes die je zelf hebt ingesteld tellen niet mee.

De kleur is de gemiddelde SNR: je eigen meting als die er is, dan een trace, dan de burentabel. Een gehoorde relay of een opgeslagen route heeft geen SNR, dus veel links tussen andere nodes zijn grijs; die staan op volgorde van het aantal pakketten. Een doorgetrokken lijn is gemeten of komt uit een burentabel, een streep-puntlijn komt uit een trace, een streepjeslijn is een gehoorde relay, een stippellijn alleen een opgeslagen route. De tekening toont de 12 sterkste links (6 op een telefoon), de lijst alle. Een pad, en soms een trace, noemt relays bij de eerste bytes van hun sleutel: passen er meer nodes, dan wordt de link alleen vastgelegd als er één duidelijk het dichtstbij is. Een link kan dus ontbreken en soms onjuist zijn.

### Trends

Het tabblad **Trends** van Meshgezondheid. **Historisch** toont opgeslagen overzichten: Netwerk, Berichten, Activiteit, drukste kanalen, pakketten per uur, padhashbreedte, regioscope, ruisvloer en MQTT-brokerstatistieken. **Live · deze sessie** toont pakketstatistieken. De korte vensters (1, 5 en 10 minuten, en deze sessie) komen uit je browser; langere vensters worden uit de database berekend.

**Nieuwe nodes per dag** (Historisch, onder Activiteit) toont hoeveel nodes voor het eerst zijn gehoord, met een staaf per uur (**24u**), per dag (**7d**, **30d**) of, met **Alles**, per dag, week of maand, afhankelijk van hoe ver je contacten teruggaan. Dagen volgen de tijdzone van je browser. Je kunt het beperken tot één type node. De regel eronder geeft het totaal en noemt de drukste staaf. Klik op een staaf voor de lijst met nodes; een naam opent die node. **+** opent de grafiek groot. Geteld worden je opgeslagen contacten, dus een verwijderd contact telt niet meer mee.

### Volglijst

De plek van **Node watch** (zie hierboven), in de groep Bewaking: de Web Push-schakelaar, de gevolgde nodes met hun toestand en de recente meldingen. **Regels bewerken** bij een node opent de regels ter plekke, met **Niet meer volgen**. **Nog een node volgen** neemt de naam van een node (kies hem uit de lijst) of de volledige publieke sleutel. **Route watch** blijft een tabblad van Meshgezondheid; de pagina heeft een knop die het opent. Hier wordt niets via de radio verzonden.

### Gebeurtenissen

Schrijf op wat je hebt veranderd of gemerkt, zoals een firmware-update, een nieuwe antenne of een storing, en zie het als markering op de grafieken. Er wordt niets vanzelf vastgelegd en niets verstuurd.

- **Gebeurtenis toevoegen** vraagt om een titel, een categorie, een tijd (of een begin en een einde), waar het over gaat (de hele installatie, één node, één kanaal of één eigen radio) en een notitie. Filter de lijst op categorie, onderwerp en tijd.
- Zodra er een gebeurtenis is, krijgen grafieken met een tijdas een vlagknop naast de **+**. Zet **Markeringen op deze grafiek** aan en vink de categorieën aan die je wilt zien. De keuze geldt voor dat soort grafiek.
- Een moment is een dunne lijn met een vlag boven de grafiek, een periode een gekleurde band. Markeringen dicht bij elkaar worden er één met een aantal. Wijs een vlag aan of tik erop voor de details, klik erop om de gebeurtenis te openen. Met het toetsenbord volgen de markeringen als lijst na elke grafiek.
- Een gebeurtenis over één node staat op de grafieken van die node en op grafieken van de hele installatie, niet op die van andere nodes.
- **Categorieën en markeringen** bevat de hoofdschakelaar, **Markeringen op elke grafiek tonen** en de categorieën met hun kleur en vorm. Ingebouwde categorieën kun je een andere kleur geven en verbergen, niet verwijderen. Dezelfde instellingen staan onder **Instellingen > Weergave en toegankelijkheid**.

### Mesh-detectie

**Repeaters ontdekken**, **Sensoren ontdekken** of **Beide ontdekken** verstuurt een kort detectieverzoek via RF en toont de nodes die antwoorden. **Regio's ontdekken** vraagt repeaters in de buurt welke regio's ze floodden, zodat je die aan je bekende regio's kunt toevoegen.

### Prestaties

Wat RTFM-EV zelf doet. **Overzicht** toont de algemene status (met de reden als er iets mis is), uptime, het proces en de host, tegels voor CPU, geheugen, event loop vertraging, asyncio-taken, pakketten per minuut, database- en radiotijden en te late achtergrondtaken, en daaronder grafieken en kaarten. De andere tabbladen tonen één kaart volledig:

- **Event loop:** de vertraging (hoe lang een klaarstaande taak wacht) en elke blokkade van 100 ms of meer. Bij een langere blokkade toont de pagina wat het proces op dat moment deed, als korte stack.
- **Achtergrondtaken:** elke doorlopende lus met status (gezond, bezig, te laat, inactief, mislukt), interval, laatste run, duur en een strook van 24 uur, plus alle asyncio-taken van dit moment.
- **Pakketverwerking:** pakketten per minuut en de tijd per stap (ontleden, opslaan, verwerken, uitzenden), met dubbele, ontsleutelde en niet te ontsleutelen pakketten.
- **Database:** grootte van het bestand en de WAL, bezette lezers, wachttijd op het slot en de traagste database-aanroepen van het laatste uur.
- **Radioverbinding:** wat de radio nu gebruikt en wat erop wacht (en hoe lang), hoe lang radio-operaties de radio bezet houden, fouten, herverbindingen en de traagste operaties.
- **Uitvoer:** MQTT en de andere fanout-modules, WebSocket-clients, TAK Stream en webpush.
- **Verzoeken:** de drukste API-routes met hun tijden en serverfouten.
- **Logs:** de laatste waarschuwingen en fouten uit de backend-log.

De pagina ververst elke 5 seconden. Live, 15m en 1h komen uit het geheugen, per 10 seconden; voor langere vensters wordt 30 dagen lang één regel per minuut bewaard. CPU is het aandeel van één core. Geheugen, threads, open bestanden en de containerlimiet komen uit Linux en tonen "–" op andere systemen. Meten kost heel weinig en er wordt niets via de radio verstuurd.

### Soundscape

Muziek gemaakt van de pakketten die je radio hoort. Start het met de geluidsknop in de kopbalk (het golficoon) of op de pagina **Soundscape** onder Tools; het blijft spelen terwijl je tussen pagina's wisselt, tot je het stopt. Je browser laat een pagina pas geluid maken na een klik, dus het start nooit vanzelf.

Elk pakkettype is een stem met een eigen lus: adverts, kanaalberichten, directe berichten, acks, paden en traces, verzoeken en antwoorden, en al het andere. Een lus speelt op zijn beurt alleen als dat pakkettype sinds de vorige beurt is gehoord, met meer noten als er meer binnenkwamen. Een helderder signaal speelt een hogere noot en een pakket met meer hops galmt langer na. Elk pakket klinkt daarnaast meteen als een heel zachte hoge noot. Is de afzender een contact met een bekende positie, dan staat het geluid links of rechts waar dat contact is.

- **Sfeer:** negen stijlen, van een stille ambient laag (Eno) tot piano, een beat-sequencer en vijf sferen met een band. Elke sfeer volgt de akkoorden, toonsoort en het tempo van een referentiestuk, nooit de melodie.
- **Muziekbed:** de aangehouden strijkers, puls en band van de sfeer. Zet het uit om alleen de pakketten te horen.
- **Volume:** het niveau van de hele soundscape.

De pagina toont een lichtveld: elk geluid is een licht in de kleur van zijn pakkettype, met een teller per stem. **Volledig scherm** zet het veld op het hele scherm voor een wandscherm; de bediening vervaagt na een paar seconden zonder beweging. Alles wordt in de browser gemaakt en er wordt niets via de radio verzonden.

### Cockpit

Een schermvullende scène voor een scherm dat niemand gebruikt: je buddy vliegt een klein schip, en alles wat beweegt of oplicht is wat je eigen radio hoort. Open **Cockpit** onder Tools; verlaat hem met Escape, **Cockpit verlaten** of terug in de browser. Hij laat alleen zien: niets hier verstuurt iets over de radio, en er wordt niets aan de mesh gevraagd.

- **Buiten het raam:** één streep voor elk pakket, in de kleur van zijn soort en feller bij een sterker signaal. Een rustige mesh drijft, een drukke is volle warp. Een vloed vult de tunnel langzaam; het flitst nooit.
- **Scope:** elke node die in de laatste 24 uur is gehoord, op zijn echte richting vanaf je eigen positie (noord is boven) en op een ring voor zijn aantal hops. Een hol gestreept teken is een geschatte positie, een halo is een node die zojuist voor het eerst is gezien. Een node waarvan de richting onbekend is staat op de gestreepte boog onder de ringen; zonder eigen positie staan ze daar allemaal.
- **Radio, Snelheid, Nodegegevens:** ruisvloer, laatste signaal, zendtijd en accu; pakketten per minuut per soort; en de node waar het schip heen gaat. Af en toe springt het schip naar een node die kort geleden is gehoord, stopt daar en toont wat erover is opgeslagen.
- **Chat:** jij kiest wat hij toont: **Uit**, **Alleen aantallen** (de standaard) of **Namen en tekst**. Met namen en tekst toont een direct bericht nog steeds alleen de afzender en een aantal, tenzij je **Toon ook de tekst van directe berichten** aanzet. Gemarkeerde berichten, geblokkeerde contacten en gedempte kanalen verschijnen nooit.
- **Je buddy:** een eigen 3D-buddy zit in de stoel met zijn rug naar je toe. Hij kijkt naar een instrument dat verandert, draait zich om bij een vermelding of een direct bericht, zet zich schrap bij een alarm en dommelt in als de mesh stil is. Elke andere buddy verschijnt op een klein cabinescherm. Met de buddy uit is de stoel leeg.
- **Als er iets mis is:** een verbroken radioverbinding stopt de motoren en dimt de cabine. Een Spam Guard lockdown, een melding van node-bewaking en een noodoproep verschijnen als een vaste kleur op het bijbehorende scherm.

**Als schermbeveiliging:** Instellingen > Weergave en toegankelijkheid > **Cockpit en schermbeveiliging** (of **Cockpit-instellingen** op de pagina) heeft één keuze voor de app: **Uit**, **Kaartcamera** (de Node Map beweegt zijn camera) of **Cockpit** (over elke pagina), en de minuten zonder invoer voordat hij start. Elke toets, klik, aanraking of muisbeweging stopt hem, en de pagina is precies zoals je hem achterliet, een half geschreven bericht inbegrepen. Hij staat uit tot je hem aanzet.

Dezelfde instellingen bevatten **Beweging** (Volledig of Rustig: rustig heeft geen vliegende strepen en geen camerabeweging), **Kwaliteit** (Normaal of Laag), **Indeling** (Automatisch laat een rechtop gehouden telefoon compact beginnen: de scope, één scherm dat wisselt en de snelheidsstrook; Volledig en Compact gelden op elke grootte), een schakelaar per instrument onder **Getoonde instrumenten** en **Warp-intensiteit**. Ze horen allemaal bij deze browser. Als je systeem om minder beweging vraagt start de cockpit rustig, en wacht de schermbeveiliging tot je zelf een beweging hebt gekozen. De kleuren volgen je thema. Zonder WebGL zegt de pagina dat en start de schermbeveiliging niet.

### Spam Guard

Spam Guard stopt kanaalspam bij je repeater. Het kijkt naar gedrag, nooit naar mensen of meningen: dezelfde tekst onder meerdere verzonnen namen, stortvloeden van kopieën en repeaters waarlangs spam het mesh binnenkomt. Zet het aan in **Instellingen > Bescherming > Spam Guard**; de pagina verschijnt dan onder Tools.

Het start in **Meekijken**: spam wordt herkend en getoond, maar er wordt niets geblokkeerd. Laat het een dag zo staan en bekijk wat het zou tegenhouden. Met **Beschermen** stuurt je host-repeater niet meer door wat een blokkade vangt. Dat verandert alleen iets in de ether zolang de host-repeater actief is.

Een **OpenHop**-radio stuurt zelf door. Daar schrijft Beschermen de blokkades in het beleid van de node, als regels waarvan de naam begint met `rtfm-spam:`, rondom je eigen regels. Je eigen regels blijven zoals ze zijn. Het einde van elke regelnaam zegt waar de blokkade vandaan komt: `(yours)` voor een blokkade die je zelf maakte of bewaarde, `(duplicate)` voor gewone duplicaatonderdrukking, `(auto)` voor de rest. Berichten die de eigen companions van de node versturen, die van jou ook, worden nooit door deze regels tegengehouden. Hiervoor zijn de API-URL en de token onder **OpenHop-beheer** in Instellingen nodig, en de beleidsmotor van de node wordt ingeschakeld. De regels gaan weer van de node af als je teruggaat naar Meekijken, pauzeert, Spam Guard uitzet of RTFM-EV afsluit. Een privékanaal wordt pas op de node afgedwongen nadat je er op de Spam Guard-pagina bij Kanalen **Ook afdwingen op de OpenHop-node** voor aanvinkt, omdat de kanaalsleutel dan naar de node wordt gekopieerd. Naar een node waarop al SpamGuard draait wordt niets geschreven.

- **Overzicht** toont de modus, of alles werkt en hoeveel spam is gestopt of doorgelaten. Met meer dan één beschermd kanaal toont **Grafieken tonen voor** de grafieken van één kanaal (de getallen erboven blijven voor alle kanalen). Onder Modus en Gevoeligheid staan **Na het meekijken vanzelf naar Beschermen** (standaard uit; staat het aan, dan zegt het Overzicht wanneer dat gebeurt of waarop het wacht, met **In Meekijken blijven** en **Opnieuw meekijken**) en **Lockdown**, voor een zware aanval: een tijdlang komen alleen namen door die al bekend zijn, elk via de repeaters waar ze meestal van worden gehoord. Bij een grote golf (veel verzonnen namen tegelijk via veel repeaters die normaal gewone chat doorgeven) start Spam Guard zelf een lockdown van 15 minuten. Die gaat alleen door zolang de golf doorgaat, hooguit 2 uur per dag; voor je eigen lockdown geldt geen daglimiet.
- **Lange lijsten** hebben een kop met een aantal. Klik erop om de lijst in te klappen; in deze browser blijft hij dan ingeklapt. **Meer tonen** haalt de volgende regels op en zegt hoeveel er nog zijn. **Actieve blokkades** zijn gegroepeerd per soort (repeaters, routes, teksten, woorden, links, lockdown). De namen achter **Vertrouwde contacten** staan eerst ingeklapt.
- **Actieve blokkades** toont de blokkades, elk met de reden en wanneer ze eindigt. Elke automatische blokkade eindigt vanzelf. **Automatische blokkades wissen** verwijdert ze en houdt ze hooguit 24 uur tegen, net als een blokkade die je zelf verwijdert. **Maximaal aantal regels tegelijk** staat onder de lijst.
- **Kanalen** bevat de kanalen die het leest (zoek een kanaal om het toe te voegen), elk met **Gelijste bots hier blokkeren** en **Spam hier herkennen**.
- **Uitzonderingen** begint met **Bekende mensen**: wie Spam Guard kent of nog leert. Zoek een naam, **Vertrouwen** houdt die voorgoed, **Vergeten** laat iemand weer als nieuw tellen. Daaronder staan de uitzonderingen (vertrouwde namen, vertrouwde contacten, nooit-vertrouwde namen, repeaters die nooit worden geblokkeerd, toegestane teksten). **Vertrouwde namen** is je eigen lijst. **De lijst Vertrouwde namen gebruiken** zet hem uit, tegen spam die een vertrouwde naam nadoet: de namen erop krijgen dan geen uitzondering, maar de lijst blijft staan en je kunt hem nog steeds aanpassen, dus weer aanzetten vertrouwt ze opnieuw. Een naam die Spam Guard zelf als bekend heeft geleerd, blijft bekend. **Vertrouwde contacten** telt de namen van je favorieten, contacten die op de radio zijn vastgezet en mensen met wie je directe berichten hebt uitgewisseld als vertrouwd. Een contact dat je alleen hebt gehoord telt niet mee: zo iemand komt erdoor zodra Spam Guard hem of haar kent, of als je het contact favoriet maakt. De lijst volgt je contacten vanzelf en je kunt hem uitzetten, want namen kunnen worden nagemaakt. Een naam op **Nooit-vertrouwde namen** wordt nooit geleerd of vertrouwd en komt dus niet op de lijst Bekende mensen; hij wordt niet geblokkeerd. Onderaan staan de instellingen voor wanneer een naam als bekend telt. **Bekende mensen zelf laten leren** zet het automatisch leren uit: Spam Guard voegt dan geen nieuwe namen toe aan Bekende mensen en telt geen berichten, ook niet bij het leren uit opgeslagen chat bij een start of reset. Namen die al op de lijst staan blijven staan tot ze verlopen of je op **Vergeten** klikt, en het risico is dat nieuwe mensen nooit vanzelf bekend worden. De knop **Toevoegen aan Bekende mensen** bij een binnenkomend kanaalbericht (zichtbaar zolang Spam Guard aan staat) maakt de afzender meteen bekend, met leren aan of uit; het wordt geweigerd bij een lege naam of een naam op Nooit-vertrouwde namen, en zo toegevoegde namen verlopen net als geleerde.
- Elke beschermingsfunctie heeft een eigen tabblad met zijn instellingen, elk met een opmerking over de bijwerkingen: **Blokkeren op bronrepeater**, **Blokkeren op berichttekst**, **Duplicaten onderdrukken** en **Afzendernamen**. Een tijdsinstelling staat op het tabblad van de functie die hem gebruikt. **Lang venster (trage spam)** en **Automatische blokkades duren** worden door meer dan één functie gebruikt en staan daarom op elk van die tabbladen: het is één instelling, en wijzig je hem op het ene tabblad, dan verandert hij op de andere ook. **Instellingen opslaan** slaat de wijzigingen van alle tabbladen samen op.
- **Blokkeren op bronrepeater** heeft ook **Mogelijk echt, tegengehouden**: berichten van normaal ogende namen die zijn tegengehouden. **Doorlaten** vertrouwt die naam, **Lijst legen** maakt de lijst leeg. Daaronder voegt **Zelf een repeater blokkeren** een repeaterblokkade toe, die voor één kanaal kan gelden; dat geeft minder regels. **Blokkeren op berichttekst** heeft **Zelf een tekst blokkeren**. Een tekst die je zelf blokkeert moet minstens 12 tekens hebben en houdt alleen namen tegen die Spam Guard niet kent: het blokkeert nooit wat bekende mensen zeggen. Tekstblokkades, en repeaterblokkades die ook bekende mensen tegenhouden, duren hooguit een week.
- **Berichten** toont wat het heeft gelezen en waarom het wel of niet ingreep. Corrigeer het met **Dit is spam** en **Geen spam**. Dezelfde twee knoppen staan bij elk kanaalbericht in de chat. Bij een gevangen bericht staat door welke blokkade en in welk kanaal. Berichten, vastgehouden berichten en de activiteitenlijst hebben elk een schakelaar **Nieuwste eerst / Oudste eerst** (standaard nieuwste eerst). **Lijst legen** maakt alleen de lijst op het scherm leeg: Spam Guard blijft die berichten als bewijs gebruiken.
- **Spambronnen** toont via welke repeaters spam binnenkomt. **Verwijderen** haalt een repeater van de lijst tot er nieuwe spam langs komt.
- **Botlijsten** bevat de botlijsten, zie **Botlijsten** hieronder. Dit tabblad werkt ook als Spam Guard uit staat: de pagina toont dan alleen dit tabblad, en Instellingen opent het met **Botlijsten openen**.
- **Instellingen** bevat de profielen en het bewijslog. Met **Een bewijslog bijhouden** aan bewaart het wat het las en je antwoorden Dit is spam / Geen spam, zoveel dagen als je instelt. Je kunt dat log downloaden, ook geanonimiseerd (namen vervangen door codes, om te delen), en het **herhalen** met de instellingen in het formulier om te zien wat die hadden tegengehouden. Een herhaling verandert niets. Onderaan staan bij **Opnieuw beginnen** twee losse resets: **Vergeet wat geleerd is** verwijdert elke blokkade (ook die van jou), de bekende namen en routes, de spambronnen, de lijsten en de cijfers; **Instellingen terug naar standaard** zet de instellingen en uitzonderingen terug naar die van een nieuwe installatie, behalve de vertrouwde en nooit-vertrouwde namen: die blijven.
- Twee instellingen om te kennen. **Herhalingen blokkeren van** bepaalt wiens herhalingen de duplicaatonderdrukking tegenhoudt: andere namen die dezelfde tekst sturen (de eerste afzender mag het opnieuw sturen), alleen dezelfde naam, of iedereen. **Misvormde berichten als spam behandelen** markeert berichten met willekeurige tekens, of van een afzender met een nooit ingestelde klok, en telt ze als verzonnen naam.
- De **herhalingsbeveiliging** (bij Duplicaatonderdrukking) houdt één naam tegen die hetzelfde bericht steeds opnieuw stuurt: na 3 kopieën in 10 minuten wachten verdere kopieën van die naam een uur. De eerste kopieën en alles wat ze verder zeggen gaan gewoon door. **Onleesbare willekeurige tekst als spam behandelen** telt korte betekenisloze tekst van een naam die Spam Guard niet kent als verzonnen naam. Een voornaam met een willekeurig label erachter (zoals `Marco-7fq2k`) telt ook als verzonnen, een roepnaam achter een naam niet.
- Een naam is **bekend** na drie echte berichten. Een nieuwe Spam Guard leert zijn eerste bekende mensen uit de chat die het afgelopen etmaal is opgeslagen. Vaste gebruikers die door een blokkade worden geraakt terwijl ze via hun gewone repeater binnenkomen, blijven meetellen richting bekend, en vaste gebruikers die dezelfde groet sturen zijn nooit een spamcampagne.
- **Beleid** is er alleen met een OpenHop-radio. Het is de beleidseditor van de node zelf: de schakelaar van de engine, de groepen en de regels. De node doet het filteren. Zolang Spam Guard is ingeschakeld staat de editor hier en niet onder Instellingen > OpenHop; met Spam Guard uit staat hij daar weer.

Een repeater is gedeeld. Wat de jouwe niet doorstuurt verdwijnt voor iedereen erachter, en zij kunnen niet zien waarom. Er is bewust geen knop om iemand op naam te blokkeren. Een botlijst met **Doorsturen blokkeren** aan is de enige uitzondering: die houdt de namen tegen die je erop zet, zie **Botlijsten**.

In de chat verbergt **Spam verbergen** in het filtermenu gemarkeerde berichten en houdt ze buiten ongelezen-tellers en meldingen. Een repeaterblokkade zorgt ervoor dat je repeater berichten niet doorstuurt; in je eigen chat verschijnen ze nog. Zet **Markeer in de chat als spam wat een repeaterblokkade tegenhoudt** aan (Blokkeren op bronrepeater, standaard uit) om nieuwe ook de markering Spam te geven, zodat Spam verbergen ze verbergt. Vertrouwde namen en toegestane teksten worden niet gemarkeerd. Een repeater draagt berichten van veel mensen, dus ook echte berichten kunnen verborgen worden: kijk onder **Mogelijk echt, tegengehouden**. Een bericht dat de duplicaatonderdrukking als herhaling heeft gevangen krijgt de markering **Duplicaat**. Dat is geen spammarkering, dus Spam verbergen laat het staan; **Duplicaten verbergen** in hetzelfde menu verbergt ze.

**Profielen.** Op het tabblad **Instellingen** bewaart **Profielen** sets detectie-instellingen onder een naam, samen met de modus. Gebruik ze als de situatie verandert: een voor een spamgolf, een voor een evenement, een voor gewone dagen.

- **Huidige opslaan als profiel** bewaart de instellingen die nu gelden.
- **Toepassen** laat eerst elke instelling zien die verandert, met de oude en de nieuwe waarde. Een profiel dat naar **Beschermen** schakelt zegt dat en vraagt om je bevestiging, want vanaf dan stuurt je repeater niet meer door wat Spam Guard blokkeert.
- **In gebruik** noemt het profiel dat je het laatst hebt toegepast. Verander je daarna een instelling, dan staat er **gewijzigd** en kun je **Opslaan in profiel** of **Terugzetten** kiezen.
- **Exporteren** downloadt een profiel als bestand dat je aan iemand anders kunt geven. **Bestand importeren** voegt een profiel uit zo'n bestand toe. Importeren past het nooit toe: bekijk eerst wat het verandert.

Een profiel bevat nooit je beschermde kanalen, kanaalsleutels, uitzonderingen, de pauze of de instellingen van het bewijslog, en toepassen laat die ongemoeid. Niets schakelt vanzelf. Heeft het formulier eronder niet-opgeslagen wijzigingen, sla die dan eerst op of verwerp ze.

### SNMP

Alle nodes waarvoor op de contactpagina SNMP is ingesteld, in één tabel. Elke rij toont de status, de naam, het adres, het schema, de laatste geslaagde uitlezing en de laatste fout, met de belangrijkste waarden naast elkaar: firmwareversie, uptime, vrije heap, grootste vrije blok, verbonden MQTT-slots, diepte van de pakketwachtrij, wifi-RSSI, ruisvloer, ontvangstfouten, laatste RSSI en laatste SNR. Een node waarvan de laatste uitlezing mislukte, is rood gemarkeerd met **Mislukt** en staat bovenaan; de waarden zijn dan die van de laatste geslaagde uitlezing. Klik op een kolomkop om te sorteren.

Klik op een rij, of op de pijl ervoor, om de eigen pagina van die node te openen (zie hieronder). **Nu uitlezen** leest één node uit en **Alles nu uitlezen** leest ze na elkaar uit. Uitlezen gaat via je netwerk (UDP) en gebruikt nooit RF. **Automatisch verversen** leest alleen opnieuw wat de server heeft bewaard, elke 10, 30 of 60 seconden, of niet. Hoe vaak een node wordt uitgelezen stel je in met **Volgens schema uitlezen** op de contactpagina. Klik op de naam van een node om die pagina te openen.

De nodepagina toont één node volledig. Bovenaan staan de status, het adres, de laatste geslaagde uitlezing en het schema, met **Nu uitlezen** en **Contactpagina openen**. Kies een periode, van 20 minuten tot 30 dagen, of **Aangepast** met een begin en een einde. Tegels tonen de nieuwste waarden en hoe vaak de node in die periode is herstart. Daaronder staan grafieken van de bewaarde uitlezingen: uptime, pakketten, ontvangstfouten, zendtijd, ruisvloer, RSSI en SNR, MQTT-slots en wachtrijdiepte, geheugen en wifi-RSSI. Ze zoomen met het scrollwiel, verschuiven door te slepen en tonen waarden als je erboven hangt. Alle waarden van de nieuwste uitlezing staan onderaan. Nieuwere DMC observer-firmware meldt ook batterij, MCU-temperatuur, resetoorzaak, dubbele pakketten, duty cycle, foutvlaggen, de duty-gate, pakketfilter-drops en buren; een waarde die de node niet meldt wordt weggelaten, en een batterij of temperatuur die het bord niet kan meten toont **n.v.t.**. Elke herstart in de periode staat in een lijst met de oorzaak die de node ervoor gaf.

Pakketten, fouten, zendtijd en overgeslagen publicaties zijn tellers die alleen oplopen sinds de node is gestart. Met **Tellers** op **Per tijd** tonen de grafieken de toename tussen twee uitlezingen, per minuut, en zendtijd als percentage van de tijd; een herstart wordt weggelaten in plaats van als daling getekend. **Totalen** toont de tellers zelf. De grafieken hebben minstens twee bewaarde uitlezingen in de periode nodig, dus zet **Volgens schema uitlezen** aan voor een node die je wilt volgen.

### Netwerkscan

Zoekt MeshCore-apparaten op je lokale netwerk (wifi of bekabeld), gecontroleerd door de server, nooit via de radio. Vul een of meer adressen of netwerken in, zoals `192.168.1.0/24`; netwerken die de app al kent (het adres van je radio en van nodes met SNMP) staan onder het veld. Alleen lokale netwerkadressen kunnen gescand worden, maximaal 1024 per scan.

**SNMP opvragen** (standaard aan) vraagt elk adres om de MeshCore SNMP-waarden. Observer-repeaters, roomservers en meshcomod-companions met SNMP aan antwoorden met hun naam en firmware. Een apparaat met een andere community antwoordt helemaal niet, dus vul de community in die je gebruikt. Uitlezen via SNMP verandert niets op een apparaat.

**App-poort opvragen** (standaard uit) maakt verbinding met de poort van het companion-protocol (TCP 5000) en vraagt elk apparaat wat het is: companion, repeater, roomserver of sensor, met naam, model en firmware. Elk MeshCore-apparaat met app-toegang via wifi antwoordt, welke firmware het ook draait. Een standaard MeshCore wifi-companion bedient één app tegelijk, dus deze controle verbreekt de verbinding van de telefoon-app of een ander programma dat hem gebruikt. De radio die deze RTFM-EV gebruikt, wordt altijd overgeslagen.

**Webconfig-pagina opvragen** (standaard uit) vraagt elk adres om de statuspagina van een DMC observer-repeater of roomserver (HTTP-poort 80). Die antwoordt alleen zolang de webconfig-pagina op de node draait (gestart met `start webconfig`), ook als SNMP uit staat. De statuspagina heeft geen inlog nodig en er wordt niets veranderd; andere webservers op je netwerk komen niet in de lijst. Een node die zo gevonden is, wordt aan zijn contact gekoppeld op het begin van zijn publieke sleutel, en **Webconfig openen** opent zijn pagina in een nieuw tabblad.

Elk gevonden apparaat staat in de lijst met zijn adres, waarop het antwoordde en zijn firmware. Een apparaat dat bij een van je contacten hoort (op de publieke sleutel, of op een naam die maar één contact heeft) linkt naar dat contact, en **SNMP instellen** slaat het gevonden adres op bij het contact, met uitlezen op schema uit; de community die je invulde gaat mee. Andere SNMP-apparaten, zoals printers of routers, zijn verborgen tot je **Andere apparaten tonen** aanvinkt. De laatste resultaten blijven staan tot de volgende scan of een herstart van de server.

### LAN-observers

Toont wat de observers op je eigen netwerk melden: repeaters en roomservers met MQTT-observerfirmware die naar een eigen MQTT-broker sturen. Uit tot je die broker invult. RTFM-EV leest alleen. Het stuurt niets naar de broker, en wat een observer meldt gaat nooit het mesh op of naar een integratie; daar is geen instelling voor.

**Broker**: adres, poort en login van je broker, TLS, het topic-voorvoegsel en hoe lang de geschiedenis bewaard blijft. **Pakketten lezen** bewaart ook de pakketten die de observers horen en verzenden, voor de pagina Pakketten, met een grens in dagen en in aantal. Het opgeslagen wachtwoord wordt nooit getoond; wijzig je het adres, de poort of de beveiliging, dan vul je het opnieuw in. De broker is van jou: staat hij ingesteld als bridge die berichten doorgeeft aan een andere broker, dan kan RTFM-EV dat niet zien of tegenhouden.

**Observer toevoegen** vraagt de publieke sleutel, een naam en een kleur. Alleen nodes op de lijst worden gelezen. Nodes die naar je broker sturen maar niet op de lijst staan verschijnen onder **Ook op je broker**, met alleen hun sleutel. De radio die RTFM-EV zelf gebruikt wordt geweigerd.

Elke observer heeft een kaart met zijn toestand (**Stil** na 15 minuten zonder bericht), batterij, ruisvloer, uptime, zendtijd en pakketaantallen, **Instellingen van de observer** (alleen lezen) en **Geschiedenis**. Hints noemen wat op de observer niet is ingesteld, met de opdracht die je daar typt. Geweigerde berichten worden onderaan de kaart geteld. **Een observer instellen** onderaan de pagina heeft de opdrachten voor de kant van de observer.

### Wardrive

Alleen aanwezig als de wardrive-plugin aan staat (`MESHCORE_WARDRIVE=true`). Eén pagina met de tabbladen **Kaart**, **Rapporten** en **Rijders**.

**Kaart**: de dekkingskaart, naar map.mesh-hunter.eu, over alles wat de wardrive-rijders hebben opgeslagen. Kies in Filters **Hex** (cellen gekleurd naar het sterkste signaal erin), **Punten** of **Auto**, en zoom, **Noorden boven** en **3D-weergave** met de knoppen rechtsboven, net als op de Nodekaart. Kies bovenaan rijders, een afzender (de doelkiezer) en een periode (snelle keuzes of Van/Tot; **Vaste link kopiëren** zet hem vast); Filters beperken op pakkettype, afzender-id en pad, en **Alles** laat die beperkingen los. Tik op een ontvangst voor alles wat erover is opgeslagen, met **Deze afzender lokaliseren** en **Deze id negeren**; tik op een cel voor het beste signaal. **Ontvangsten** toont de nieuwste 200, in twee richtingen gekoppeld aan de kaart. **Nodeposities** (de speld) toont waar nodes zeggen te staan tegenover waar ze gehoord werden, en in de derde stand het bereik van elke repeater; tik op een repeater om zijn bereik te houden en de rest te dimmen. **Lokaliseren** schat waar één afzender vandaan zendt, met een heatmap en de luidste ontvangst. **Exporteren** maakt een kaart Gehoorde repeaters van de weergave. **Nu onderweg** toont de rijders van wie de pagina in de laatste 10 minuten iets uploadde; de vizierknop vliegt erheen. **Bekijken als** toont precies wat één rijder, of de leden van een groep samen, zouden zien. De instellingen van de kaart staan in het adres, dus een link opent dezelfde kaart. Kanalen, brokers en de RSSI-kalibratie staan in **Instellingen > Wardrive**.

**Rapporten**: toont de ritten van alle rijders (een rit loopt van Rit starten tot Rit stoppen op de wardrive-pagina; een pauze van meer dan 10 minuten begint een nieuwe). Hernoem een rit, geef hem notities, splits hem op een tijdstip, voeg ritten van een radio samen, of verwijder er een (hij gaat uit RTFM-EV; de collectors houden wat ze kregen). Beperk de lijst op gebruiker, groep, radio en periode, vink ritten aan, en het rapport eronder gaat over die ritten (of, zonder vinkjes, over alles wat de filters tonen): wat er gereden is, hoe goed het gebied gedekt is (zeshoekige cellen, kies 720 tot 40 m), waar de dekking zwak is of ontbreekt (de cellen om aan te wijzen bij een verzoek om een node), en welke nodes waar en hoe goed gehoord worden. Maak een deelkaart (Rit, Dekking, Zwakke plekken; met **Kaart uitsnijden** kies je de weergave waarop hij getekend wordt) of exporteer de ontvangsten, de cellen, de kaartdata (GeoJSON) of de sporen (GPX); een bestand van een ingekort rapport heeft `-truncated` in de naam. Een ander filter wist de aangevinkte ritten. Rijders hebben hetzelfde op de pagina, in de tabbladen Ritten en Rapporten, voor wat hun zichtbaarheid toont.

**Rijders**: elke rijder met wat hij mag zien (eigen gegevens, zijn groepen of iedereen), Uitgeschakeld, Verwijderen, zijn radio's en groepen, wanneer hij voor het laatst inlogde, **Wachtwoord instellen** (RTFM-EV verstuurt geen mail, dus dit is het herstel; zijn sessies eindigen), **Kaart bekijken als** hem, en het logboek van inlogpogingen, accountwijzigingen en bewerkte ritten.

### Vloot

Het apparatenregister: één rij per apparaat dat je bijhoudt, met wat alleen jij ervan weet. Dat is je eigen label, het serienummer van de organisatie, het serienummer van de hardware, model, rol, wifi- en bluetooth-MAC-adres, aan wie het is toegewezen, de locatie, een status en notities. De status is **Op voorraad**, **Geplaatst**, **Onderhoud**, **Kwijt**, **Gestolen** of **Buiten gebruik**. Niets op deze pagina gebruikt de radio.

Een apparaat kan de publieke sleutel van een node hebben. Als een contact die sleutel heeft, toont de rij de naam van de node en wanneer die het laatst is gezien, en toont de pagina van het apparaat het type en de positie onder **Op de mesh**. Die waarden komen van het contact en worden niet gekopieerd, dus ze zijn altijd actueel. De sleutel is optioneel: je kunt een apparaat registreren dat nog in de doos zit, of de sleutel invullen van een node die nog niet is gehoord.

**Apparaat toevoegen** opent een leeg formulier. Een apparaat heeft minstens een label, een serienummer van de organisatie of een publieke sleutel nodig. **Mijn eigen nodes toevoegen** verschijnt als nodes waarvan deze radio de eigenaar is nog niet in het register staan, en voegt ze toe als **Geplaatst**. Op een contactpagina doet **Aan vloot toevoegen** hetzelfde voor die ene node en opent **Vlootgegevens openen** het bijbehorende apparaat. Zoeken kijkt in elk veld, de statuslijst beperkt de tabel, en een kolomkop sorteert die. **CSV exporteren** en **JSON exporteren** bewaren de rijen die worden getoond.

Op de pagina van een apparaat slaat **Opslaan** alleen op wat je hebt gewijzigd. **Apparaat verwijderen** vraagt om een tweede klik; het verwijdert het apparaat en laat het contact met rust. Een contact verwijderen verwijdert het apparaat ook niet. Met meer dan één radio heeft elke radio zijn eigen register.

**Logboek.** Elk apparaat heeft een logboek. Kies de soort regel (onderhoud, storing, plaatsing, houder, firmware of notitie), het tijdstip, wat er is gebeurd, en eventueel wie het deed en details, en kies **Regel toevoegen**. Het logboek toont de nieuwste regel eerst; de schakelaar **Nieuwste eerst / Oudste eerst** erboven draait dat om. Als je een nieuwe status of een nieuwe naam onder **Toegewezen aan** opslaat, schrijft de app die wijziging zelf in het logboek, met de oude en de nieuwe waarde. De lijst toont de datum van het laatste onderhoud.

**Wat de node heeft gemeld.** Voor een apparaat met een publieke sleutel toont **Op de mesh** ook de accuspanning en temperatuur van de nieuwste opgeslagen telemetrie en de firmwareversie die de node het laatst heeft gemeld, met de herkomst: het eigenaarspaneel van de repeater, een SNMP-uitlezing of de verbonden radio zelf. De pagina vraagt dit nooit aan een node. Een node toont geen accu zolang hij niet op een van de lijsten met gevolgde telemetrie staat, en geen firmware zolang het eigenaarspaneel niet is opgehaald en SNMP niet is ingesteld.

**Aandacht nodig.** Een waarschuwingsteken in de lijst markeert een apparaat dat kwijt of gestolen is, en een geplaatst apparaat waarvan de node langer dan de limiet niet is gezien, waarvan de accu onder de limiet zit, of dat een andere firmware meldt dan de **Gewenste firmware**. Vink **Aandacht nodig** aan om alleen die te zien. De twee limieten staan onder **Aandachtsregels** (om te beginnen 48 uur en 3,5 volt). Voor een apparaat dat kwijt of gestolen is toont de apparaatpagina de laatst bekende posities van de node.

**Sleutelkluis.** Dit onderdeel bestaat alleen als de server is gestart met de kluis ingeschakeld (zie de geavanceerde README); anders zie je het niet. De kluis bewaart privésleutels en wachtwoorden van je apparaten, versleuteld. De eerste keer stel je een wachtwoordzin in: die is niet te herstellen, dus zonder die zin zijn de opgeslagen geheimen verloren. Daarna ontgrendel je ermee, en de kluis vergrendelt weer na 15 minuten zonder gebruik en als de server herstart. Op de pagina van een apparaat sla je een geheim op met een soort, een label en de waarde. De lijst toont alleen soort, label en datum. **Tonen** laat één waarde zien en **Verbergen** haalt hem weer van het scherm; elke keer tonen wordt in de auditlog vastgelegd. Een apparaat dat nog geheimen heeft kan niet worden verwijderd. Onder **Sleutelkluis** op de vlootpagina kun je de kluis vergrendelen, de wachtwoordzin wijzigen, alle geheimen **Exporteren** naar een bestand dat met een eigen wachtwoordzin is versleuteld, zo'n bestand **Importeren** en de auditlog lezen. Gebruik de kluis alleen via HTTPS: de pagina waarschuwt als dat niet zo is.

**Sleutel genereren.** Voor een apparaat zonder publieke sleutel biedt het kluisgedeelte een nieuw sleutelpaar aan. Je kunt de eerste hex-tekens opgeven die je wilt (hooguit vier) en kiezen dat de eerste twee bytes, of de eerste byte, bij geen enkele bekende node in gebruik zijn. De privésleutel gaat de kluis in en de publieke sleutel komt op het apparaat te staan. Er wordt niets naar een radio gestuurd: om de sleutel op een toestel te zetten toon je hem en voer je hem daar zelf in.

**Configuraties.** De pagina van een apparaat bewaart de configuratiebestanden van dat apparaat. **Importeren** neemt het bestand dat de Dutch MeshCore toolbox op de pagina USB config opslaat voor een repeater of roomserver, of het configuratiebestand van **Instellingen > Radio** voor een companion. Kies of het is wat het apparaat had (**Uitgelezen uit het apparaat**) of wat het moet hebben (**Gewenst**), en vul als je wilt de rol, de firmwareversie en een label in. De app kiest een profiel aan de hand van het bestand (standaard firmware, DMC-repeater, DMC-observer of companion); je kunt dat aanpassen. Elke import is een nieuwe regel, dus de lijst is ook de geschiedenis. Een repeater of room server aan een USB-kabel kan hier ook gelezen en ingesteld worden: zie **USB-kabel** hieronder.

Een opgeslagen configuratie bevat nooit een geheim. De privésleutel, wachtwoorden, tokens en sleutels in een bestand worden eruit gehaald bij het importeren. Is de sleutelkluis ontgrendeld, dan gaan ze de kluis in en toont de configuratie op hun plek **Geheim, in de kluis**. Staat de kluis uit of is hij vergrendeld, dan worden ze niet bewaard en vertelt de pagina hoeveel er zijn weggelaten: ontgrendel de kluis en importeer het bestand opnieuw om ze te bewaren. Heeft het apparaat een publieke sleutel en hoort de privésleutel in het bestand bij een andere, dan wordt het bestand geweigerd.

**Bekijken** toont een configuratie per onderdeel. **Vergelijken** laat zien wat afwijkt van een andere configuratie van hetzelfde apparaat; geheimen worden vergeleken op hun kluisregel en nooit getoond. **Exporteren** slaat het bestand weer op zonder de geheimen, onder de naam die de toolbox gebruikt. **Exporteren met geheimen** is er zolang de kluis ontgrendeld is, vraagt een tweede klik en wordt vastgelegd in het logboek; dat bestand bevat de geheimen als leesbare tekst. Een configuratie verwijderen laat de geheimen in de kluis staan. Een apparaat verwijderen verwijdert ook zijn configuraties.

**Wat de node meldde.** Een geopende configuratie laat ook zien waar hij afwijkt van wat de node het laatst meldde. De app kijkt naar wat hij al heeft opgeslagen voor de node met de publieke sleutel van het apparaat: de repeaterpanelen die je ervoor hebt geopend (**Node-info**, **Radio-instellingen**, **Advertentie-intervallen**, **Eigenaarsinfo**, **Regio's**) en zijn SNMP-polls. Vergeleken worden de naam, de positie, de radiowaarden, het zendvermogen, de airtime-factor, repeat, flood max, de advert-intervallen, de eigenaarsinfo en de thuisregio. Elk verschil staat er met het paneel waar het uit komt en wanneer dat is opgeslagen. Instellingen zonder opgeslagen waarde worden genoemd, zodat je ziet welk paneel je moet openen. Er wordt hier niets aan de node gevraagd, dus een opgeslagen waarde kan ouder zijn dan de huidige instelling van de node. Het bestand van een companion en een apparaat zonder publieke sleutel hebben niets om mee te vergelijken.

**Configuratiesjablonen.** **Opslaan als sjabloon** bij een geopende configuratie maakt er een sjabloon van zonder de naam, de positie en de geheimen. **Configuratiesjablonen** op de pagina Vloot toont ze. Een sjabloon heeft een document (JSON) en variabelen. Schrijf `{{name}}` in het document waar een variabele moet komen; `{{asset.label}}`, `{{asset.org_serial}}` en `{{asset.site_name}}` zijn er altijd. Een variabele is tekst, een getal, of ja of nee, en kan een standaardwaarde hebben. Een sjabloon bevat nooit een geheim: laat zo'n sleutel leeg of schrijf `{"$secret": null}`. Terug op de pagina van een apparaat vraagt **Maken uit een sjabloon** om de variabelen en slaat het resultaat op als een configuratie **Gewenst**.

**USB-kabel.** Onderaan het blok Configuraties opent **Apparaat verbinden** een repeater of room server die met USB op deze pc is aangesloten. Dat vraagt om Chrome of Edge, en de app geopend als `http://localhost:8000` op die pc (of via HTTPS); sluit de toolbox of een ander programma dat de poort gebruikt. **Apparaat lezen** toont de naam, rol, firmware, het board en de publieke sleutel, en of het dit apparaat uit het register is. **Opslaan als momentopname** bewaart de instellingen als configuratie, met de geheimen in de kluis zoals bij een geïmporteerd bestand. Een apparaat zonder publieke sleutel kan die van het aangesloten apparaat krijgen als je dat aanvinkt. Om een configuratie toe te passen kies je die en druk je op **Apparaat lezen en de wijzigingen tonen**: de app leest het apparaat opnieuw en toont elk verschil, elke opdracht op volgorde, en wat hij overslaat en waarom. De privésleutel schrijven en de radio wijzigen (frequentie, bandbreedte, SF, CR) hebben elk hun eigen vinkje, dat elke keer uit staat. Er wordt niets verstuurd voordat je aanvinkt dat je de opdrachten hebt nagekeken en op **Versturen** drukt. De opdrachten gaan een voor een, elke instelling wordt teruggelezen, en het toepassen stopt bij het eerste antwoord dat niet klopt. Het resultaat komt in het logboek van het apparaat. De app stuurt nooit `erase` of `reboot` en wijzigt de regioboom niet; herstart het apparaat zelf als een instelling dat nodig heeft. Niets hiervan gaat via de radio van deze app. Probeer het eerst op een reserve-apparaat, niet op de radio waar de app op draait.

**Apparaat in gebruik nemen.** Op de pagina Vloot neemt **Apparaat in gebruik nemen** een repeater of room server aan de USB-kabel in een keer door dit alles. Na **Apparaat lezen** zoekt het het apparaat in het register met dezelfde publieke sleutel, of biedt het aan er een te maken met de naam, rol en het board van het aangesloten apparaat. Een nieuw apparaat kan zijn eigen sleutel houden, of een nieuwe sleutel krijgen die in de sleutelkluis gemaakt wordt (de kluis moet ontgrendeld zijn). Daarna: de huidige instellingen opslaan als momentopname "voor" (niet bij een nieuwe sleutel, want die horen bij de oude sleutel), een sjabloon kiezen en de variabelen invullen, de gewenste configuratie toepassen met hetzelfde overzicht, dezelfde vinkjes en bevestiging als hierboven, **Apparaat opnieuw lezen en vergelijken**, het resultaat opslaan, en **Afronden** zet de status (geplaatst of op voorraad) en schrijft een regel in het logboek. Vink bij een nieuwe sleutel tijdens het toepassen **Ook de privésleutel schrijven** aan; het aangesloten apparaat is pas na een herstart het nieuwe apparaat, dus vergelijk na de herstart opnieuw.

**Webconfig (LAN).** Een DMC observer kan ook gelezen en ingesteld worden via zijn webconfig op je LAN, vanuit **Webconfig (LAN)** onderaan het blok Configuraties. Bewaar eerst het beheerderswachtwoord van de node in de sleutelkluis (soort **Beheerderswachtwoord**) en houd de kluis ontgrendeld. Typ het LAN-adres van de node. Draait de webconfig niet, dan stuurt **Webconfig starten (via de radio)** die ene opdracht via de radio naar de node, pas na een tweede klik; log er eerst op in op zijn repeaterpagina. Op een observer zonder wifi-instellingen opent dit in plaats daarvan zijn installatie-toegangspunt, dat geen login heeft. **Via het LAN lezen** toont de node en kan opslaan wat de webconfig laat zien als momentopname; dat is geen volledige back-up, want de webconfig verbergt sommige instellingen. Toepassen werkt als via de kabel: eerst elke wijziging en elke opdracht, een bevestiging, dan een opdracht per keer, elk teruggelezen. De privésleutel en het gastwachtwoord worden nooit via het LAN ingesteld. **Webconfig stoppen** als je klaar bent: op het LAN blijft hij draaien tot hij gestopt wordt. De webconfig gebruikt gewone HTTP, dus het beheerderswachtwoord gaat onversleuteld over je LAN.

### Pakketten

Eén pagina met drie tabbladen: **Live feed**, **Geschiedenis** en **Analyseren**. Het open tabblad zit in het adres (`#packets`, `#packets/history`, `#packets/analyze`); de oude links `#raw`, `#packet-history` en `#analyze` openen hun tabblad. Wisselen van tabblad houdt de live pakketten vast: de feed toont dezelfde lijst als je terugkomt.

### Live feed

Een live lijst van elk pakket dat de radio hoort. Met **Filters** (pakkettype en padbreedte), pauzeren en hervatten, automatisch scrollen, oudste of nieuwste eerst, **Herhalingen groeperen op inhoud**, een hexfilter, **Statistieken tonen**, en een optioneel geluid per pakket (Geiger, Sonar of Waterdruppel). Klik op een pakket voor een uitsplitsing per byte. Elk pakket toont datum en tijd. Onder **Filters** verbergt **Misvormde verbergen** kanaalberichten met willekeurige tekens of van een afzender met een nooit ingestelde klok; je keuze wordt in deze browser onthouden.

Met een OpenHop-radio toont een pakket ook de beleidsregel die erover beslist, bijvoorbeeld **Drop-regel** gevolgd door de naam van de regel, in rood bij een drop. RTFM-EV bepaalt dat aan de hand van een kopie van het beleid van de node, dus het is een indicatie: de node zelf beslist, en een op de node gewijzigde regel kan een minuut op zich laten wachten. De regel wordt bij het pakket opgeslagen, dus de vermelding staat er ook nog na opnieuw laden en op het tabblad Geschiedenis. Onder **Filters** laat **Alleen pakketten waarover een beleidsregel besliste** al het andere weg.

### Geschiedenis

Hetzelfde soort lijst over alles wat in de database is opgeslagen. Kies 1, 3, 6, 12 of 24 uur of een datumbereik, en blader terug met **Ouder laden**. Filter op payloadtype, hopbreedte of hex, en zoek op berichttekst, afzender of kanaal. Selecteer rijen en kies **CSV exporteren**.

**pcapng exporteren** slaat de geselecteerde rijen op als capturebestand voor [Wireshark](https://www.wireshark.org/), te lezen met de MeshCore-dissector uit de community ([aaronb/wireshark-meshcore](https://github.com/aaronb/wireshark-meshcore); installeer die zoals dat project beschrijft). Elk opgeslagen pakket is één frame, dus een pakket dat meerdere keren is gehoord staat er één keer in. Elk frame begint met een radioheader van 6 bytes met de SNR; een pakket zonder opgeslagen SNR krijgt 0. De pakketten staan in de volgorde waarin ze zijn opgeslagen, oudste eerst, hoe de lijst ook is gesorteerd. RTFM-EV slaat tijden op in hele seconden, dus pakketten uit dezelfde seconde tonen in Wireshark dezelfde tijd en houden die volgorde. Het bestand gebruikt linktype 147 (DLT_USER0), dat de dissector voorlopig gebruikt: zodra MeshCore een officieel linktype heeft, moeten bestanden van nu misschien opnieuw worden geëxporteerd. Net als de CSV bevat het bestand de ruwe pakketten, ook adverts en versleutelde berichten. Er wordt niets via de radio verzonden.

Met een OpenHop-radio tonen pakketten die zijn ontvangen sinds de update waarmee dit kwam ook de beleidsregel die erover besliste, net als in de live feed. Zoeken vindt een pakket op de naam van die regel, onder **Filters** staat **Alleen pakketten waarover een beleidsregel besliste**, en de CSV heeft een kolom voor de actie en een voor de regel. Een pakket dat meerdere keren is gehoord wordt één keer opgeslagen, met de regel van de eerste ontvangst. Hoe ver je terug kunt, hangt af van je instellingen voor databewaring.

### Pakketten van LAN-observers

**Bron** op de Live feed en Geschiedenis kiest wiens pakketten je ziet: **Mijn radio** (telkens als je de pagina opent), **LAN-observers** of **Beide**. Daarvoor moet **Pakketten lezen** aan staan op de pagina LAN-observers. Rijen van een observer hebben een gestreepte rand en de naam van de observer. **verzonden** betekent dat de observer het pakket zelf uitzond, **Ook mijn radio** dat je eigen radio het ook ontving. De filters werken er ook op; zoeken kijkt alleen naar de naam van de observer.

Deze pakketten blijven in RTFM-EV. Je kunt ze niet selecteren of exporteren, en hun details hebben geen analyzerlinks en niets dat deelt of verzendt. Ze tellen niet mee in statistieken, Mesh Health, Spam Guard of op de kaart. Een kanaalbericht dat alleen een observer hoorde blijft versleuteld.

De details van een pakket van je eigen radio krijgen een onderdeel **Ook gemeld door** als LAN-observers hetzelfde pakket meldden, met hops, RSSI en SNR per observer.

### Analyseren

Plak een ruw pakket als hex om het byte voor byte gedecodeerd te zien.

### Wie hoorde dit

Elke pakketuitsplitsing (vanuit elk tabblad van Pakketten of vanuit een bericht) heeft een onderdeel **Wie hoorde dit**. Het toont de pakkethash, die voor elke doorgestuurde kopie van één pakket gelijk is, en een link naar de pagina van het pakket op elke analyzersite die je met een pakketadres hebt ingesteld (Instellingen > Gegevens en opslag).

**Vraag** stuurt die hash naar de analyzer die is ingesteld als **Analyzer voor routecontroles en pakketopzoekingen** (Instellingen > Gegevens en opslag > Externe analyzers; standaard meshcore-analyzer.eu) en toont de observers daar die het pakket ontvingen, met regio, tijd, RSSI en SNR. Zo vergelijk je je eigen ontvangst met de rest van het netwerk. Er wordt niets verstuurd tot je op de knop drukt, en de analyzer krijgt de hash, niet het pakket. De analyzer kent alleen wat zijn eigen observers hoorden; een leeg antwoord betekent dus niet dat niemand het pakket hoorde.

### Mesh-visualisatie

Een 3D-grafiek van de mesh, opgebouwd uit live pakketten. Nodes zijn bollen en pakketten zijn geanimeerde bogen. Met de bediening stel je in welke nodes je ziet en hoe de grafiek beweegt, en **Wissen & resetten** begint opnieuw.

### Trace

Bouw een lus van repeaters en trace die terug naar je radio. Zoek repeaters op naam of sleutel en voeg ze toe in de volgorde waarin ze doorlopen moeten worden, of voeg een eigen hop toe als prefix van 1, 2 of 4 bytes. Kies daarna **Trace versturen**. De resultaten tonen de SNR per hop en een kleine kaart. Dit verstuurt iets via RF.

Het tabblad **Antennetest** vergelijkt antennes op je radio. Vul de naam van de antenne in, kies de nodes (repeaters en roomservers die je radio direct hoorde staan al aangevinkt) en kies **Test starten**. Elke node krijgt een paar directe traces, één tegelijk. Per trace noteert RTFM-EV hoe goed de node jou hoorde (TX) en hoe goed jij het antwoord hoorde (RX); geen antwoord telt als gemist. De afgeronde run wordt opgeslagen met een rapport: nodes die antwoordden, antwoordpercentage, gemiddelde TX- en RX-SNR en een tabel per node. Wissel de antenne, draai opnieuw met dezelfde nodes en vink daarna twee of meer opgeslagen runs aan om ze naast elkaar te vergelijken. Dit verstuurt iets via RF, en als je de Trace-pagina verlaat stopt een lopende test.

Het tabblad **Records** bewaart je beste traces die terugkwamen, op zes kaarten: langste afstand, verste node, langste losse etappe, meeste hops, de zwakste verbinding die nog werkte en de grootste lus. Elke voltooide trace telt vanzelf mee, ook die van de antennetest en een directe trace vanuit een chat. Een trace waarbij de positie van je radio of van een hop niet bekend is (een eigen prefix heeft er nooit een), telt niet mee op de vier kaarten die afstand of oppervlakte meten. Een trace die een verbinding twee keer in dezelfde richting gebruikt, telt niet mee voor langste afstand, meeste hops en grootste lus. Bij gelijke stand houdt de oudste trace het record. **Toon op kaart** tekent de trace; de prullenbak verwijdert hem, en de op een na beste neemt het over. Vanaf dit tabblad wordt niets verstuurd.

### Berichten zoeken

Zoeken in de volledige tekst van directe berichten en kanaalberichten. Gebruik `user:` of `channel:` om te verfijnen (zet namen met spaties tussen aanhalingstekens). `region:` filtert op de regio waarmee een bericht is verzonden: een regionaam, `region:none` voor berichten zonder regio, of `region:unknown` voor een regio die deze app niet kan benoemen. Resultaten staan nieuwste eerst; de schakelaar **Nieuwste eerst / Oudste eerst** naast het zoekvak draait dat om, ook voor resultaten na de eerste pagina. **Sorteren op** kan de resultaten ook ordenen op **Gesprek** of **Afzender** (A tot Z of Z tot A). Klik op een resultaat om naar dat bericht te springen.

### Vermeldingen

Elk opgeslagen bericht waarin je wordt vermeld als `@[naam van je radio]`, in kanalen en DM's, standaard nieuwste eerst. De schakelaar **Nieuwste eerst / Oudste eerst** bovenaan draait dat om, en **Meer resultaten laden** gaat door in de gekozen volgorde. **Sorteren op** kan ook ordenen op **Gesprek** of **Afzender** (A tot Z of Z tot A). De keuzes worden per lijst in deze browser bewaard. Wat de chat verbergt, blijft hier ook weg (geblokkeerde afzenders, bots als die verborgen zijn, verborgen hopbreedtes en SF's, misvormde en spamberichten als die verborgen zijn). Klik op een vermelding om ernaartoe te springen; **Meer resultaten laden** gaat verder terug en de vernieuwknop leest de lijst opnieuw.

### Bladwijzers

Elk bericht met een bladwijzer, standaard nieuwste bladwijzer eerst. De schakelaar **Nieuwste eerst / Oudste eerst** bovenaan draait dat om, ook in de weergave **Alleen met bladwijzer** van een chat (elk met een eigen keuze, bewaard in deze browser). **Sorteren op** kiest **Bladwijzer gezet** (wanneer je hem zette), **Berichttijd**, **Gesprek** of **Afzender**; de laatste twee lopen van A tot Z of van Z tot A. Geef een bericht een bladwijzer met de bladwijzerknop als je erover beweegt; daarna toont het een bladwijzericoon en kun je met de notitieknop een korte notitie toevoegen (tot 500 tekens). Hier klik je op een bladwijzer om ernaartoe te springen, pas je de notitie aan, verwijder je de bladwijzer of download je alle bladwijzers als **Markdown** of **CSV**. In een chat toont **Alleen bladwijzers** in het filtermenu de bladwijzers van die chat, ook die ver terug in de geschiedenis. Gegevensbewaring verwijdert nooit een bericht met een bladwijzer; verwijder je het bericht zelf, dan verdwijnt de bladwijzer ook. Er wordt niets via de radio verzonden.

### Channel Registry (Kanaalregister)

Een lokale catalogus van bekende kanalen. Het is een naslaglijst, niet de lijst met kanalen die de app volgt. Je kunt items toevoegen, bewerken, filteren, importeren en exporteren, synchroniseren vanaf een externe lijst, en met **Aan kanalen toevoegen** een kanaal gaan volgen. Privé-items worden nooit geëxporteerd. In een kanaal opent het registerpictogram in de kop (of **Bewerken in Kanaalregister** in het kanaalinfopaneel) het item van dat kanaal direct in bewerkmodus; ontbreekt het, dan wordt het eerst toegevoegd.

**Uit catalogus** opent de communitycatalogus van kanalen ([meshcore-channels](https://github.com/marcelverdult/meshcore-channels), CC0-1.0, publiek domein). Kies een land (alleen landen met kanalen staan in de lijst), zoek op naam of omschrijving, vink de kanalen aan die je wilt en kies **Toevoegen aan register**. De lijst toont 100 kanalen tegelijk; **Meer tonen** laadt de volgende 100. Kanalen die al in je register of kanalenlijst staan, zijn gemarkeerd. **Toevoegen aan register en kanalen** voegt ze ook toe aan de kanalen van de app, net als **Aan kanalen toevoegen**: hashtagkanalen krijgen de sleutel die van de naam is afgeleid, kanalen met een eigen sleutel (gemarkeerd met **eigen sleutel**) krijgen de sleutel uit de catalogus. Er wordt niets via de radio verzonden. De server haalt de catalogus hooguit eens per uur op bij GitHub.

**Bron** schakelt over naar de **MCCL-masterlijst** ([MCCL](https://github.com/Elektr0Vodka/MCCL), de lijst achter **Bekende kanalen (MCCL)** in de Kanaalzoeker). Die heeft geen landen of omschrijvingen, dus je kiest geen land en de registeritems krijgen geen land. Een hashtagkanaal in MCCL waarvan de sleutel niet van de naam is afgeleid, wordt weggelaten: het register bewaart alleen namen en de app zou een andere sleutel gebruiken.

### Kanaalzoeker

**Kanaalzoeker tonen** opent een paneel dat probeert de namen te vinden van kanalen waarvan je geen sleutel hebt, met woordenlijsten en brute force op je GPU. Met **Woordenlijsten** kies je welke lijsten meedoen, in elke combinatie: Engels, Nederlands, **Bekende kanalen (MCCL)** (een korte lijst met kanaalnamen die op het netwerk zijn gezien, standaard aan) en lijsten die je zelf uploadt. Het snelst gaat het met WebGPU (bijvoorbeeld Chrome of Edge 113 of nieuwer, en HTTPS wanneer je niet op `localhost` werkt); zonder WebGPU zoekt hij met CPU-workers, wat veel trager is. Gevonden kanalen kunnen opgeslagen pakketten ontsleutelen.

**Prestaties** (ingeklapt tot je het opent) bepaalt hoe de zoeker je computer gebruikt. De instellingen worden in deze browser onthouden en gelden voor de volgende zoektocht:

- **GPU**: **Automatisch** (de standaard) gebruikt de GPU als de browser WebGPU heeft en anders CPU-workers. **Uit (alleen CPU)** gebruikt altijd CPU-workers.
- **GPU-intensiteit**: hoe lang elke GPU-batch mag duren. **Licht** (0,25 s) houdt het scherm vloeiend, **Normaal** (1 s) is de standaard, **Turbo** (10 s, de vroegere turbomodus) is het snelst maar kan de computer laten haperen. Een wijziging geldt vanaf het volgende pakket, ook tijdens het zoeken.
- **CPU-workers**: hoeveel achtergrondthreads op de CPU zoeken. **Automatisch** gebruikt er één minder dan de logische kernen die je browser meldt. Alleen gebruikt als de zoeker op de CPU draait.
- **Standaardwaarden herstellen** zet alle drie terug. GPU en CPU-workers zijn vergrendeld terwijl de zoeker zoekt. Tijdens het zoeken toont de voortgangsregel waarop hij draait en de sleutels per seconde.

**Leren van chat** bouwt woordenlijsten uit de woorden die mensen in kanaalchat gebruiken. Het leest alleen opgeslagen berichten: geen privéberichten, geen eigen berichten, en er wordt niets via de radio verzonden. Een woord blijft over als het een hashtag-kanaalnaam kan zijn (kleine letters `a-z`, `0-9` en `-`, 2 tot 30 tekens; letters met accenten worden omgezet, dus `zürich` wordt `zurich`) en nog in geen van je geüploade of geleerde woordenlijsten staat.

- **Live leren** (standaard uit) leert van chat terwijl die binnenkomt. Kies wat er met een nieuw woord gebeurt: **vasthouden om te beoordelen** of **direct aan de woordenlijst toevoegen**. Woorden gaan naar de lijst die je kiest, of naar een nieuwe lijst **From chat**. **Nooit leren van deze kanalen** begint met `#coredrive` en `#wardrive`; voeg je eigen kanalen toe.
- **Beoordelen** toont vastgehouden woorden met het aantal berichten waarin ze stonden. Kies woorden en voeg ze aan een lijst toe, of wijs ze af zodat ze niet opnieuw worden aangeboden.
- **Opgeslagen chat scannen** leest de laatste 24 uur, 7 dagen, 30 dagen of alle opgeslagen chat één keer en toont nieuwe woorden om uit te kiezen. Er wordt niets opgeslagen totdat je woorden toevoegt.
- **#kanaal-vermeldingen** telt elke `#naam` die in kanaalchat wordt genoemd (standaard aan, ook opgeslagen chat van eerder), toont welke kanalen je al hebt en welke nog niet gevonden zijn, en het laatste bericht als je eroverheen beweegt. **Genoemde #kanalen** onder **Woordenlijsten** geeft deze namen aan de zoeker.

**Woordenlijsten** toont elke lijst die de zoeker kan gebruiken, met het aantal woorden: zet elke lijst aan of uit (of **Alles aan** / **Alles uit**), zet hem hoger of lager (lijsten worden van boven naar beneden geprobeerd en de eerste treffer telt), bekijk de woorden, zoek en download ze, of download alle gebruikte woorden. Je eigen lijsten (geüpload of uit Leren van chat) kun je bewerken: woorden toevoegen, aangevinkte woorden verwijderen of de lijst verwijderen.

**Zoekmethoden** bepaalt hoe elk pakket wordt doorzocht, apart voor **live** pakketten (die binnenkomen terwijl de zoeker open is) en **opgeslagen** pakketten (uit een historische scan): **Woordenlijsten** aan of uit, woordparen, en **Namen raden** (elke naam van de gekozen minimale tot maximale lengte; elk extra teken duurt ongeveer 37 keer langer). **Gevonden bericht mag zoveel dagen ouder zijn dan het pakket** (standaard 30) houdt verkeerde sleutels tegen die toevallig oud ogende tekst opleveren. Met namen raden uit slaat **Mislukte opnieuw proberen bij n+1** die pakketten over.

**Historische scan** doorzoekt groepsberichten die al in de database staan maar niet ontsleuteld konden worden, zodat kanalen uit het verleden gevonden kunnen worden. Kies hoe ver terug (standaard alles wat is opgeslagen), hoeveel per kanaalhash per ronde (de eerste byte van een kanaalsleutel; standaard 8, nieuwste eerst, drukste hashes eerst) en hoeveel per ronde maximaal (standaard 2048, één ronde over alle 256 hashes), en dan **Historische scan starten** en **Kanalen zoeken**. Als de zoeker een ronde heeft afgewerkt, neemt de volgende ronde de volgende nieuwste nog niet geprobeerde berichten, totdat elk opgeslagen bericht in de periode is geprobeerd; **Historische scan stoppen** beëindigt hem en haalt de wachtende uit de wachtrij. Live pakketten gaan voor. Pakketten van kanalen die je al hebt zijn ontsleuteld en komen niet terug, dus een tweede kanaal met dezelfde hash wordt niet gemist. Een gevonden kanaal ontsleutelt de andere opgeslagen berichten als **Historische pakketten ontsleutelen als sleutel gevonden** aan staat, en de wachtrij slaat opgeslagen pakketten over die zo al ontsleuteld zijn. Het leest alleen opgeslagen pakketten; er wordt niets via de radio verzonden.

**Losmaken** opent de zoeker in een eigen venster, zodat hij blijft zoeken als je van pagina wisselt, herlaadt of het hoofdtabblad sluit. De zoeker in het hoofdtabblad laat dan zien dat het venster open is en zoekt zelf niet; **Venster tonen** haalt het naar voren. Het venster maakt geen geluid en geeft geen meldingen. Browsers vertragen verborgen vensters, dus houd het zoekervenster zichtbaar (niet geminimaliseerd) voor volle snelheid.

**Woorden verbergen die de zoeker al heeft** laat ook de Engelse en Nederlandse lijsten weg, die in de browser staan. Het live leren kan die niet controleren, dus met **direct aan de woordenlijst toevoegen** kunnen ook gewone woorden in de lijst komen.

### Kennisbank

Je eigen lijst met handige links, gegroepeerd per categorie. **Link toevoegen** maakt een nieuwe aan; het kruisje haalt een link uit de Kennisbank maar laat hem staan in Instellingen > Over en links > Links en externe tools > Links. Daar zet het boekpictogram bij elke link (ingebouwd of eigen) hem in of uit de Kennisbank.

### Gebruikershandleiding

Deze pagina. Open hem via Hulpmiddelen of met het adres `#manual`. Hij volgt de taal van de interface. Klik op een kop in de inhoudsopgave om naar dat hoofdstuk te springen.

<!-- id: settings -->

## Instellingen

Open Instellingen met de knop in de bovenbalk (met een MCEU-thema: onderaan de zijbalk of het telefoonmenu). De secties zijn ingedeeld naar taak; op een telefoon klapt elke sectie ter plekke uit.

- **Instellingen zoeken** (bovenaan) vindt een instelling op naam of beschrijving, in de taal die je gebruikt, in alle secties. Kies een resultaat om de sectie bij die instelling te openen.
- Een label bij elke groep zegt waar die bewaard wordt: **Deze browser** (alleen deze browser), **Server** (elke browser die de app opent) of **Radio** (de verbonden radio).
- Naast het zoekveld toont **Opslaan...**, **Opgeslagen** of **Opslaan mislukt** de stand van wijzigingen die zichzelf opslaan. Knoppen zoals **Radioconfiguratie opslaan** slaan nog steeds hun eigen kaart op.
- Een sectie verlaten met wijzigingen die nog niet zijn opgeslagen (elk instellingenformulier met een eigen opslagknop dat je hebt aangepast maar niet opgeslagen) vraagt eerst: **Verder bewerken** of **Wijzigingen weggooien**.
- Oude links naar de vroegere secties (`#settings/local`, `#settings/radio-app`, `#settings/fanout`, `#settings/database`, `#settings/handy-info`) werken nog en openen de sectie waar die inhoud nu staat.

### Radio

- **Identiteit:** radionaam, privésleutel (alleen schrijven) en je `meshcore://`-contactlink.
- **Radioparameters:** voorinstelling, frequentie, bandbreedte, spreading factor, coding rate, zendvermogen en padhashmodus (1, 2 of 3 bytes per hop, als de firmware het ondersteunt).
- **Locatie**, telemetrie delen, en **Adverteren & ontdekken** (advertinterval en knoppen om een advert te versturen).
- **Berichten:** extra ACK's, **Onbeantwoorde kanaalberichten automatisch opnieuw verzenden** en de standaard floodscope.
- Bekende regio's voor het decoderen van pakketten met een regioscope, inclusief **Nederlandse scopes laden**.
- **Uit community-catalogus** (onder Bekende regio's) opent de community-regiocatalogus ([meshcore-regions](https://github.com/marcelverdult/meshcore-regions), CC0-1.0, publiek domein). Kies een land, zoek op code of naam, klap takken van de boom open en vink de codes aan die je wilt, en kies dan **Toevoegen aan bekende regio's**. De code (bijvoorbeeld `nl-nh-ams`) is de regionaam die in de lijst komt; de tekst ernaast is alleen een label. Codes die al in de lijst staan zijn gemarkeerd met **Bekend**, en er wordt niets verwijderd. De catalogus bevat elke code die iemand heeft aangemeld, dus veel codes worden niet in de lucht gebruikt. Een code toevoegen die niemand gebruikt kan geen kwaad: er past geen pakket op. Er wordt niets via de radio verzonden. De server haalt de catalogus hooguit eens per uur op bij GitHub.
- **Max contacten op radio**, **Configuratie exporteren** en **Importeren en herstarten**.
- **Vermeldingsticker tonen** en **Vermelde kanalen automatisch aan register toevoegen**.
- Op meshcomod-firmware (DMC-EV) een paneel **Meshcomod (DMC-EV)** met CAD- en GPS-instellingen. Builds met het ontvangstfilter krijgen een kaart **Companion-ontvangstfilter**: filterinstellingen, afzender- en tekstregels, geblokkeerde padprefixen, tellers van verborgen berichten met een grafiek, en een back-up per radio die je na het flashen kunt terugzetten. Het draait op de radio en zendt nooit uit.
- meshcomod toont ook een contact **Meshcomod**. De chat daarmee is de eigen opdrachtregel van je radio: wat je daar stuurt (`help`, `status`, `wifi scan`, `wifi status`, `tcp on`/`off`, `ble on`/`off`, `ota check` en meer) draait op de radio en gaat nooit via LoRa de lucht in, en de radio antwoordt in dezelfde chat. Knoppen boven de chat zetten een veelgebruikte opdracht in het berichtveld. Opdrachten die de radio herstarten of de app van de radio kunnen afsluiten (`reboot`, `bootloader`, `ota update`, `wifi off`, `wifi clear`, `tcp off`, `ble off`) vragen eerst om bevestiging. De opdrachtregel in **Instellingen > Radio** en op **Mijn node** neemt deze opdrachten ook aan: hij stuurt ze naar het Meshcomod-contact en toont het antwoord, dat ook in deze chat verschijnt. De chat gaat niet naar MQTT, Home Assistant of andere koppelingen en geeft geen meldingen; trace, padontdekking, telemetrie en de toestemmingsschakelaars zijn voor dit contact verborgen.
- Zonder verbonden radio blijven de blokken **Berichten**, **Adverteren & ontdekken** en de OpenHop-koppeling zichtbaar maar uitgeschakeld, met een melding dat ze een verbonden radio nodig hebben. De blokken die de radio zelf uitlezen ontbreken tot er een is verbonden.

### Verbinding

- **Verbinding:** Opnieuw verbinden, en **Verbinding verbreken**, dat automatisch opnieuw verbinden pauzeert zodat een ander apparaat de radio kan gebruiken. Heb je loadouts, dan biedt Verbinding verbreken aan er eerst een te laden.
- **Radio’s:** elke radio die met deze installatie verbonden is geweest, met de eerste en laatste verbindingstijd, ook als er geen radio verbonden is. De laatst verbonden radio heeft het label **Huidig**. Een radio met **Wacht op antwoord** kun je hier beantwoorden (zie Van radio wisselen). Bij een vervangen radio kun je wijzigen wat de nieuwere radio overneemt, of **Vervangingskoppeling verwijderen**. Elke radio heeft een eigen notitie (**Notitie opslaan**). Elke radio behalve de huidige kun je verwijderen met **Radio verwijderen**. Je moet dit bevestigen en kunt aanvinken dat ook de geschiedenis van batterij, ruisvloer en zendtijd van die radio wordt verwijderd. Niet aangevinkt blijft die geschiedenis bewaard zonder radio en staat ze op Mijn node onder "Voor radio-registratie". Contacten, berichten en pakketten blijven ongewijzigd.

**Doorsturen naar aanmelden** (deze browser) is voor een installatie achter een reverse proxy die het aanmelden regelt: als de sessie is verlopen gaat de app naar het adres dat je invult, of wordt de pagina opnieuw geladen als het veld leeg is.

### Host-repeater

RTFM-EV kan elk ontvangen pakket beoordelen zoals een repeater dat zou doen. **Schaduwmodus** telt wat doorgestuurd of weggegooid zou worden en stuurt nooit iets door. Regiofilters, een zendtijdbudget dat ook de duty-cyclelimiet van je band volgt, timing en beleidsregels zijn instelbaar, met live statistieken. Live herhalen (gewapende modus) vereist de serverinstelling `MESHCORE_HOST_REPEATER_ENABLED=true`, ondersteunde firmware, een toegestane frequentieband en een uitdrukkelijke bevestiging. **Ontwapenen (noodstop)** stopt het, en na een herstart is hij altijd ontwapend. Zorg dat je op jouw locatie een repeater mag gebruiken. **Regio-gating** sluit de buitenste regio’s zolang de radio meer dan de drempel (standaard 5%) van de laatste minuut zendt, en opent ze één voor één weer als het rustiger wordt. Het **DMC-pakketfilter** volgt de DMC-repeaterfirmware: hop- en snelheidslimieten, een minimale SNR, geblokkeerde kanalen en padprefixen, afzender- en tekstregels, een advertvenster per node, een maximale berichtleeftijd en een **Dry-run**-schakelaar die alleen telt. Onder **Meer controles** staan vier opties die standaard uit staan: een loopcontrole, een controle van de adverttijd, een hoplimiet voor floods zonder regio, en een kanaal-whitelist met een optionele daglimiet voor kanalen die er niet op staan. Afzender- en tekstregels kunnen patronen gebruiken zoals `koop|verkoop` of `Bot[0-9]{2}`; boven de regels staat een korte uitleg, en een patroon met een fout wordt bij het opslaan geweigerd. De regels lezen Public en de **Gevolgde kanalen**: een `#`-kanaal op naam, een privékanaal met zijn sleutel. De sleutel wordt op de server bewaard en niet meer getoond. **Uitzonderingen** laten een afzender langs de regels, op één kanaal of op alle. Het optionele **Buren opvragen** zendt uit: elke 12-336 uur stuurt het één zero-hop discover en vraagt het elke naburige repeater naar zijn regio’s.

**Filtersjablonen**, boven in het pakketfilter, zijn kant-en-klare instellingen tegen de spam die in 2026 op de Nederlandse mesh te zien was: drie voor één soort spam, vier voor een soort plek. Kies er een om te lezen wat hij verandert en hoeveel gewoon verkeer hij ook tegenhoudt. **Dit sjabloon gebruiken** vult alleen het formulier in, met proefdraaien aan tenzij je dat uitvinkt; met **Opslaan** gaat het in. Een sjabloon vervangt het hele filter, behalve je gevolgde kanalen, uitzonderingen en de vrijstelling voor contacten. **Sjabloon ongedaan maken** vult het filter van ervoor weer in, ook na opslaan, in dezelfde browser. **Een sjabloonbestand laden** neemt een bestand uit de Dutch MeshCore-toolbox en noemt de instellingen die het moest overslaan.

### OpenHop

Alleen zichtbaar als de verbonden node een OpenHop-node is. Stel het adres en de token van de OpenHop-API in en beheer daarna configuratie, systeem, updates, beleid en plugins. Acties met echte gevolgen vragen om bevestiging.

### Berichten en chat

**Chatweergave** (deze browser): laatste gesprek opnieuw openen, focus op het berichtveld, rijke inhoud, hopbreedte bij paden, chatopmaak, citaten bij antwoorden, het SMAZ-pictogram, gesplitste berichten en kaartvoorbeelden van locaties. **Chatverwerking** (server): klikbare links, linkvoorbeelden (geladen op verzoek), herkenning van publieke sleutels en van coördinaten. **Vervangen tijdens het typen** (deze browser), en de modelaanbieder voor **Vertalen** en samenvattingen van ongelezen berichten (server).

**Samenvattingen van ongelezen kanaalberichten** (server, standaard uit) laat een taalmodel een korte samenvatting schrijven als je een kanaal met ongelezen berichten opent. **Modelaanbieder** is Ollama op je eigen server, een OpenAI-compatibele API (OpenAI, OpenRouter, of je eigen LM Studio, vLLM of llama.cpp) of de Anthropic API.

- Bij een gehoste aanbieder verlaten de ongelezen berichten van elk kanaal dat je opent en de berichten die je vertaalt deze computer, met namen van afzenders en kanalen, en elk verzoek kan geld kosten.
- Er wordt niets verstuurd tot het adres en het model zijn ingevuld en de schakelaar aan staat. Een andere aanbieder zet dit weer uit en verwijdert de opgeslagen sleutel.
- **API-sleutel** staat op de server en wordt nooit meer getoond; een databaseback-up bevat hem wel. Een adres op een andere server verwijdert hem. **Sleutel verwijderen** wist hem.

### Meldingen en geluid

**Geluid per gebeurtenis** (hieronder), **Noodmeldingen**, **Node watch** (Web Push aan of uit, en een link naar de pagina Volglijst met de gevolgde nodes en recente meldingen), meldingen voor nieuwe nodes (deze browser) en **Web Push-meldingen** met de apparaten die ze ontvangen.

**Geluid per gebeurtenis** heeft een rij voor **Direct bericht**, **Vermelding**, **Kanaalbericht**, **Roombericht**, **Batterij bijna leeg** en **Pakkettik**: een schakelaar, een geluid en **Testen**. Het volume en je eigen geluid gelden voor alle gebeurtenissen. De instellingen tellen voor elke browser die de app opent, tenzij je **Alleen dit apparaat** aanvinkt.

- Een bericht geeft hoogstens één geluid, en geen voor het gesprek dat je bekijkt, voor geblokkeerde afzenders, voor berichten die je filters verbergen of voor een gesprek waarvan je het geluid hebt gedempt (de bel in de chatkop).
- **Vermelding** (in een kanaal of room): **Altijd, ook op gedempte kanalen**, **Aan**, of **Zoals een kanaalbericht** (dan beslist de rij van het kanaal of de room). Staat de schakelaar uit, dan is een vermelding stil.
- **Batterij bijna leeg** klinkt één keer als je eigen radio onder het waarschuwingsniveau zakt (20%, tenzij gewijzigd onder **Bureaubladmaatje**) en pas weer nadat hij hersteld is, of als **Node watch** een batterijmelding geeft voor een gevolgde node.
- **Pakkettik** klinkt hoogstens vier keer per seconde en blijft stil zolang het geluid van de live feed of de soundscape speelt.
- Een browser speelt pas geluid nadat je een keer op de pagina hebt geklikt of getypt.

### Contacten en kanalen

**Gevolgde repeatertelemetrie** en **Gevolgde contacttelemetrie**, **Contactbeheer** (nieuwe nodetypen blokkeren; de lijst met geblokkeerde contacten, verwijderen in bulk en namen opzoeken staan op de pagina Contactenoverzicht, met een link vanaf hier), **Loadouts**, en **Synchronisatie deels bekende nodes**, dat nodes die je alleen van een prefix kent vergelijkt met de nodelijst van de analyzer. Je beoordeelt elke match voordat hij als omkeerbare zachte koppeling wordt opgeslagen. Telemetrie wordt één keer per uur verzameld, op de **Minuut van het uur** die je bij Gevolgde Repeatertelemetrie instelt. **Automatisch** leidt een minuut af van de sleutel van je radio; geef nodes die dicht bij elkaar staan verschillende minuten, zodat hun verzoeken niet tegelijk de lucht in gaan.

### Bescherming

De schakelaar voor **Spam Guard** en **Spam verbergen in chat**, de link naar **Botlijsten**, **Verbergen op naampatroon** en **Misvormd: klok van afzender loopt voor**. Alles wordt op de server bewaard.

**De persona-namen toevoegen**, onder Verbergen op naampatroon, zet de zes naamfamilies uit de spam van 2026 in de lijst. Sla de patronen op en vink **Berichten van passende namen verbergen** aan om ze te gebruiken; **De persona-namen verwijderen** haalt ze er weer uit. Dit verbergt berichten alleen voor jou: ze worden nog doorgestuurd. Een patroon waarvan het controleren heel lang kan duren, zoals `(a+)+` of `.*.*.*.*`, wordt bij het opslaan geweigerd.

### Botlijsten

Een botlijst noemt bekende bots: een exacte afzendernaam, met optioneel een publieke sleutel en een notitie. De lijsten staan op het tabblad **Botlijsten** van de Spam Guard-pagina (Tools). Ze werken zonder Spam Guard: met Spam Guard uit opent **Instellingen > Bescherming > Botlijsten > Botlijsten openen** de pagina met alleen dat tabblad.

- **Schakel** een lijst **in** en de afzenders erop krijgen in de chat een **Bot**-markering. Een naam moet exact overeenkomen, hoofdletters inbegrepen, dus iemand die dezelfde naam gebruikt wordt ook gemarkeerd. **Nooit een bot** haalt een naam eruit, op welke lijst hij ook staat.
- **Bots verbergen** (daar, of in het filtermenu van de chat) verbergt afzenders van de lijsten in de chat en houdt ze buiten ongelezen-tellers, vermeldingen en meldingen. Zoeken toont ze nog wel.
- **Nieuwe lijst** maakt een eigen lijst en **Namen** opent hem om te bewerken. In de chat bieden de acties van een bericht **Toevoegen aan botlijst** en, voor een naam die op een lijst staat, **Geen bot**.
- **Exporteren** schrijft een lijst naar een bestand. **Bestand importeren** bewaart zo'n bestand als een nieuwe eigen lijst, uitgeschakeld, zodat je hem kunt lezen voordat je hem inschakelt.
- **Abonneren op URL** vraagt het `https`-adres van een lijstbestand. De lijst wordt eerst getoond, daarna alleen-lezen en uitgeschakeld bewaard, en één keer per dag ververst; **Nu verversen** doet dat meteen. De host van de lijst ziet bij elke verversing je internetadres. Een verversing die mislukt laat de namen staan die je had en toont waarom.
- Eén lijst wordt met RTFM-EV meegeleverd. Die is alleen-lezen en staat uit tot je hem inschakelt.
- **Doorsturen blokkeren** (per lijst, standaard uit) zorgt dat je repeater kanaalberichten van de namen op die lijst niet meer doorstuurt. Het werkt via Spam Guard: alleen in **Beschermen**, op de beschermde kanalen, en in de ether alleen zolang de host-repeater gewapend is of de regels op de OpenHop-node staan. De regel onder de schakelaar zegt **Actief op N kanalen**, of waarop gewacht wordt.
- Namen die een verversing aan een abonnement toevoegt worden meteen gemarkeerd in de chat, maar je repeater stopt pas met doorsturen nadat je ze hebt bevestigd. De lijst toont dan **N nieuwe namen om te beoordelen**, met **Bevestigen**, **Alles bevestigen** en **Geen bot**. Wie Doorsturen blokkeren inschakelt voor een abonnement krijgt eerst de namen te zien.

Doorsturen blokkeren houdt alleen je eigen repeater tegen: andere repeaters sturen het bericht nog door, en het komt nog steeds bij jouw node aan. Het geldt alleen voor kanaalberichten, want een repeater kan niet zien wie een direct bericht stuurde. Wie onder een naam van de lijst schrijft, wordt ook tegengehouden.

### Kaart en locatie

De startweergave van de kaart, **Handmatige locaties** (uit: de handmatige locatie van een contact wordt alleen gebruikt zolang de node er geen adverteert; aan: die gaat altijd voor de geadverteerde, op de kaart en bij afstanden, verbindingen, bereik en TAK Stream; de geadverteerde locatie blijft bewaard, en je radio, companion-apps, wardrive en MCP blijven die gebruiken), de hoogtebron voor zichtlijnen, de **Kaarttegelcache** (zie Back-up, herstel en databewaring), het antenneregister, **Afstandseenheden** en **Coördinaatformaat** (deze browser) en de **Externe analyzer-node-laag**.

### Weergave en toegankelijkheid

Taal, **Hetzelfde op al je apparaten** (welke instellingen deze browser deelt), kleurthema (inclusief vier CRT-fosforthema's) en CRT-schermeffecten, het **Bureaubladmaatje** (nadat je het thema Windows 95 hebt gebruikt), **Winter**, branding (appnaam en pictogram, gedeeld door alle apparaten), een lokaal label, **Datum- en tijdnotatie**, de statusbalk (batterijweergave, statuspunt), relatieve lettergrootte en **Toegankelijkheid** (een kleurenblindmodus en een leeslettertype voor dyslexie, bovenop elk thema).

### Koppelingen

**MQTT en automatisering** (zie Integraties), het **MeshCore TEAM-baken**, de status van **TAK-stream** en de **Companion-brug**, en de SNMP-agent.

**SNMP-agent** (standaard uit) laat een monitoringsysteem zoals LibreNMS of Zabbix deze node via SNMP uitlezen, met de 22 waarden van de eerste observer-firmwareversie. Stel de UDP-poort en een eigen community in; publiceer in Docker ook de poort. De agent is alleen-lezen en gebruikt de radio nooit.

### Gegevens en opslag

Databaseoverzicht, opslag opruimen, **Databewaring**, back-up en herstel, en synchronisatieadressen voor het kanaalregister, de woordenlijst van de kanaalzoeker en externe analyzers, waaronder de analyzer voor routecontroles en pakketopzoekingen.

**Nieuwe contacten** beperkt hoeveel nieuwe contacten ontvangen adverts per uur mogen maken (standaard 500, `0` voor geen limiet). Een node die wordt overgeslagen komt erbij zodra een latere advert van die node binnenkomt, en contacten die je al hebt worden altijd bijgewerkt. **Ongebruikte contacten verwijderen die 30 dagen niet gehoord zijn** staat standaard uit; zie **Databewaring** hieronder voor wat het nooit verwijdert. **Historische DM's automatisch ontsleutelen** zoekt naar oude directe berichten wanneer een nieuw contact verschijnt: nieuwe contacten worden een halve minuut verzameld en in één ronde doorzocht, met minstens vijf minuten tussen twee rondes, en het zoeken wacht zolang er in tien minuten meer dan 30 nieuwe contacten bijkwamen. Een zoekactie die je zelf voor een contact start, loopt meteen.

### Over en links

Versie, links naar de changelog en het melden van bugs, een updatecontrole, **Diagnose voor een bugmelding** en **Debug-ondersteuningssnapshot openen**.

**Links en externe tools** (voorheen Handige Info): **Instellen** toont externe node-analyzers en synchronisatiebronnen. Namen opzoeken via een analyzer stuurt per opzoeking maar één publieke sleutel, en alleen als je op een knop drukt. **Links** bevat handige naslagsites; met het boekpictogram bij een link verschijnt hij in Hulpmiddelen > Kennisbank.

<!-- id: integrations -->

## Integraties

Open **Instellingen > Koppelingen** en kies **Integratie toevoegen**. Soorten:

- **Privé-MQTT:** berichten doorsturen naar je eigen broker, ruw en/of ontsleuteld. Ontsleutelde berichten gaan als platte tekst, dus gebruik een broker die je vertrouwt.
- **Community MQTT/meshcoretomqtt:** een feed van ruwe pakketten voor community-aggregators, zodat je radio als observer kan dienen. Regionale voorinstellingen zijn ingebouwd. Onder **Pakketten publiceren** kun je de payloadtypes aanvinken die verzonden worden (niets aangevinkt verzendt alles). Pakketten die binnenkomen terwijl de broker onbereikbaar is, worden bewaard (tot het ingestelde aantal, standaard 500) en met de tijd waarop ze zijn gehoord verzonden zodra de verbinding terug is. **Weigeringen van de broker tonen** leest het foutentopic van je node, voor brokers die er een publiceren.
- **Home Assistant MQTT Discovery:** apparaten en entiteiten verschijnen automatisch in Home Assistant: een apparaat voor de lokale radio, een berichtgebeurtenis, telemetriesensoren voor gevolgde repeaters en GPS-trackers voor gekozen contacten. Repeaters moeten eerst gevolgd worden voor telemetrie voordat ze in de keuzelijst verschijnen.
- **Webhook:** ontsleutelde berichten naar een URL, optioneel ondertekend.
- **Apprise:** stuurt berichten door naar Discord, Telegram, e-mail en vele andere diensten. Onder het berichtbereik beperkt **Alleen kanaalberichten die mij vermelden** de kanaalmeldingen tot berichten met `@[naam van je radio]`; directe berichten veranderen niet. Een URL die mislukt wordt apart opnieuw geprobeerd, en een URL die Apprise weigert of niet kan bereiken verschijnt als fout bij de integratie.
- **Amazon SQS:** ruwe of ontsleutelde pakketten naar een wachtrij.
- **Kaartupload:** uploadt gehoorde repeaters en roomservers naar map.meshcore.io of een vergelijkbaar eindpunt, met een proefmodus en een optionele geofence.
- **Observer-pollmetingen:** alleen ontvangen. Leest de ondertekende repeatertelemetrie die DMC-observer-pollfirmware via MQTT publiceert, controleert elke handtekening en voegt de metingen toe aan de telemetriegeschiedenis van de repeater. Er gaat niets over de radio.

Elke integratie heeft een **Berichtbereik**: alle berichten, geen, alleen de opgegeven kanalen en contacten, of alles behalve de opgegeven.

<!-- id: backup-retention -->

## Back-up, herstel en databewaring

Alle gegevens staan in één SQLite-database (standaard `data/meshcore.db`). Beheer die onder **Instellingen > Gegevens en opslag**.

### Back-up

- **Back-up downloaden** slaat een consistente momentopname op in je browser, ook terwijl de app draait.
- **Back-ups ook opslaan in een serverpad** schrijft dezelfde momentopname naar een map op de server. **Nu back-up naar server maken** doet dat meteen.
- **Automatisch back-uppen naar het serverpad** maakt elke N uur een back-up en bewaart de nieuwste N bestanden. Alleen automatische back-ups worden rondgedraaid.

### Herstel

Kies een bestand, of druk op **Herstellen** naast een bestand onder **Back-ups op de server**. Het bestand wordt gecontroleerd en klaargezet, en er verandert niets tot je de server herstart. Tot die tijd gooit **Herstel annuleren** het weg. Bij de volgende start wordt de huidige database als pre-restore-bestand bewaard en wordt de back-up ingewisseld. Ongedaan maken doe je door het pre-restore-bestand op dezelfde manier te herstellen. Een herstel vervangt alles wat na het maken van de back-up is vastgelegd.

### Databewaring

**Databewaring** bepaalt hoeveel dagen elk soort geschiedenis bewaard blijft; `0` bewaart voor altijd. Het gaat om ruwe pakketten, berichten, adverts, telemetrie, verbindings- en relaygegevens, apparaatgeschiedenis, ruisvloer, batterij, zendtijd en advertpaden.

- Opruimen gebeurt ongeveer een minuut na het starten en daarna volgens schema. **Nu opruimen** doet het meteen.
- Een lagere waarde verwijdert oudere gegevens bij de volgende ronde. Een hogere waarde haalt verwijderde gegevens niet terug.
- Als een bericht wordt opgeruimd, verdwijnt ook het ruwe pakket.
- **Alles bewaren (analyzer)** zet elke limiet op 0. **Standaardwaarden herstellen** zet de standaardlimieten terug.
- **Ongebruikte contacten verwijderen die 30 dagen niet gehoord zijn** (Instellingen > Gegevens en opslag > Nieuwe contacten, standaard uit) loopt mee met het opschonen. Een contact gaat alleen weg als niets laat zien dat je het gebruikt hebt: het is geen favoriet, heeft geen bericht in een van beide richtingen, geen bijnaam, notities, eigenaar, handmatige locatie of accu-, voedings- of vaartuiggegevens, geen routeoverride of vastgehouden route, staat niet op de radio en is niet vastgezet, heeft geen rechten en wordt niet genoemd in een botlijst, nodebewaking, fleet, sensor, SNMP, dashboard of andere instelling. Wat over de node is waargenomen gaat mee weg, berichten nooit, en een latere advert voegt de node weer toe als nieuw contact.

### Kaarttegelcache en loadouts

- **Kaarttegelcache** (Instellingen > Kaart en locatie, standaard uit) laat de server kaarttegels die je bekeken hebt bewaren, zodat die gebieden offline werken. Esri-tegels worden nooit bewaard.
- **Loadouts** (Contacten en kanalen) zijn benoemde groepen kanalen en contacten. **Op radio laden** voegt alleen toe, verwijdert nooit, en meldt het resultaat per item. Er wordt niets verstuurd. De app deelt de radio bij de volgende herverbinding of volledige synchronisatie opnieuw in, dus laad een loadout vlak voordat je de verbinding verbreekt.

<!-- id: troubleshooting -->

## Problemen oplossen

**De pagina is leeg of verouderd na een update.** De server levert de gebouwde frontend. Bouw na het bijwerken de frontend opnieuw en ververs de pagina.

**Berichten blijven op de radio staan en verschijnen nooit.** Start de server met `MESHCORE_ENABLE_MESSAGE_POLL_FALLBACK=true`, dat de radio elke 10 seconden bevraagt.

**"Sommige berichten ontbreken mogelijk" na een herverbinding.** Zolang RTFM-EV niet verbonden is, bewaart de radio maar een paar berichten (16 op de meeste borden) en gooit hij de oudste kanaalberichten eerst weg. De waarschuwing verschijnt als de wachtrij van de radio vol was bij het verbinden, dus kanaalberichten uit die tijd kunnen verloren zijn. Houd de app verbonden om dat te voorkomen.

**Waarschuwing dat automatisch bevestigen van DM's misschien niet voor alle contacten werkt.** De contactentabel van de radio is vol of kon niet gelezen worden. Versturen en ontvangen werken gewoon. Verlaag **Max contacten op radio**, of wis de contactentabel van de radio met een andere MeshCore-client en herstart.

**MQTT maakt geen verbinding op Windows.** Start de server met `--loop none`.

**De kanaalzoeker meldt dat WebGPU niet beschikbaar is.** Hij zoekt dan met CPU-workers, wat veel trager is. Voor de GPU gebruik je Chrome of Edge 113 of nieuwer, via HTTPS tenzij je op `localhost` werkt.

**Web Push werkt niet.** Push vereist HTTPS. Stel voor iOS en Safari `MESHCORE_VAPID_SUBJECT` in op een echt `mailto:`-adres.

**Een bericht toont Mislukt.** Er kwam na alle pogingen geen bevestiging. Gebruik **Opnieuw proberen** om een nieuwe kopie te versturen.

**Een node is in de lucht, maar de tijd bij laatst gehoord verandert niet.** De adverts dragen een oudere tijd dan een die eerder is ontvangen, meestal omdat een herstart de klok heeft teruggezet. Open het contact: **Adverts van deze node worden overgeslagen** toont beide tijden, en met **Adverts weer accepteren** wordt de volgende advert overgenomen.

**Een bug melden.** Onder Instellingen > Over en links geeft **Diagnose voor een bugmelding** één kort blok met de versies, radio, verbinding, aantallen integraties, databasegrootte en aantallen fouten. Gebruik **Kopiëren** of **Downloaden**. Er staan geen geheime sleutels, wachtwoorden, posities, berichten of contactnamen in.

**Een bug melden** in dezelfde kaart opent een venster met een categorie (Bug, Functieverzoek, Vraag / anders), een titel, je omschrijving en, indien aangevinkt, het diagnoseblok en de huidige pagina. Je ziet precies de tekst die **Melding kopiëren** kopieert. **Issuepagina openen** opent een nieuwe GitHub-issue met alleen het sjabloon en de titel in de link; plak je melding daar. De app verstuurt niets. **Toon een meldknop in de bovenbalk** (standaard uit) zet hetzelfde venster één klik dichtbij.

Schermafbeeldingen: kies een bestand, plak het, of gebruik **Scherm vastleggen** (alleen via https of localhost). Ze blijven in de browser tot je het venster sluit; kopieer of download ze en voeg ze zelf aan de issue toe. Een schermafbeelding kan namen, berichten, sleutels en posities tonen, en Anonimiseren geldt daar niet voor.

**Anonimiseren** staat standaard aan en maskeert adressen, hostnamen, je accountnaam in bestandspaden en de naam en publieke sleutel van je radio. Het geldt ook voor de debug-ondersteuningssnapshot en de logregels daarin.

Voor logs start je de server met `MESHCORE_LOG_LEVEL=DEBUG` en gebruik je **Debug-ondersteuningssnapshot openen**. Met Anonimiseren aan worden in de logregels ook kanaalsleutels en andere lange hex-reeksen weggehaald en contactnamen, bijnamen en kanaalnamen gemaskeerd, en debugregels van bibliotheken van derden worden weggelaten. De app schrijft geen berichttekst in zijn log. Wat nog zichtbaar kan zijn: namen van mensen die niet in je contacten staan, oude namen, namen korter dan drie tekens of die gewone woorden zijn, de eerste tekens van publieke sleutels van contacten, en tekst die in een foutmelding wordt aangehaald. Controleer dus wat je deelt.
