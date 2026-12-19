export type HelpBlock =
  | { kind: "p"; text: string }
  | { kind: "h"; text: string }
  | { kind: "list"; items: string[]; ordered?: boolean }
  | { kind: "formula"; text: string };

export interface HelpTopic {
  id: string;
  title: string;
  blocks: HelpBlock[];
}

const p = (text: string): HelpBlock => ({ kind: "p", text });
const h = (text: string): HelpBlock => ({ kind: "h", text });
const list = (...items: string[]): HelpBlock => ({ kind: "list", items });
const steps = (...items: string[]): HelpBlock => ({ kind: "list", items, ordered: true });
const formula = (text: string): HelpBlock => ({ kind: "formula", text });

export const helpTopics: HelpTopic[] = [
  {
    id: "purpose",
    title: "1. K čemu aplikace slouží",
    blocks: [
      p("Aplikace hledá vaši kandidátní rezonanční frekvenci dýchání: tempo pomalého dýchání (obvykle 4,5–7 dechů za minutu), při kterém se tep rozkmitá nejvíc a nejpravidelněji. Toto tempo se používá při nácviku HRV biofeedbacku a rezonančního dýchání."),
      p("Během testu postupně dýcháte podle paceru několika tempy. Hrudní pás posílá intervaly mezi jednotlivými stahy srdce (RR intervaly) a aplikace pro každé tempo spočítá, jak silně a jak uspořádaně na něj tep odpovídá. Tempo s nejlepší odpovědí označí jako kandidáta."),
      h("Co výsledek není"),
      list(
        "Není to lékařská diagnóza ani zdravotnický prostředek.",
        "Aplikace neměří krevní tlak, takže přímo neměří baroreflexní citlivost. Rezonanci odhaduje jen z odpovědi tepu.",
        "Bez dechového senzoru aplikace neví, jak jste skutečně dýchali. Předpokládá, že jste přesně sledovali pacer.",
        "Jedno měření je odhad. Spolehlivý je až výsledek, který se zopakuje v různých dnech.",
      ),
    ],
  },
  {
    id: "usage",
    title: "2. Jak pracovat s aplikací",
    blocks: [
      steps(
        "Zařízení – nasaďte si hrudní pás a klepněte na Vyhledat HR senzor. Vyhovuje jakýkoli hrudní pás, který přes Bluetooth posílá RR intervaly (Polar, Garmin, Wahoo, Suunto a další). Počkejte, až se rozběhne záznam a kvalita bude nad 70 %.",
        "Protokoly – zkontrolujte nebo upravte, která tempa se budou testovat a jak dlouho (viz téma 4).",
        "Měření – vyberte protokol, typ paceru (kruh nebo křivka) a pokyny (zvuk, hlas, vibrace). Potvrďte bezpečnostní pokyny a zahajte měření. Test lze pozastavit, tempo opakovat nebo přeskočit a kdykoli ukončit – data se uloží.",
        "Výsledek – po skončení se otevře vyhodnocení: kandidátní frekvence, spolehlivost odhadu, porovnání všech temp a grafy.",
        "Historie – porovnání měření v čase. Surová data exportujete z výsledku do CSV a JSON.",
      ),
      h("Praktické poznámky"),
      list(
        "Při prvním hledání senzoru telefon požádá o povolení přístupu k zařízením v okolí (Bluetooth).",
        "Data se ukládají jen v tomto telefonu. Důležitá měření si exportujte.",
        "Během měření zůstává obrazovka zapnutá. Aplikaci nechte v popředí a telefon mějte do 2 m od pásu.",
        "Když se měření nečekaně přeruší, nabídne aplikace při příštím otevření jeho uložení.",
      ),
    ],
  },
  {
    id: "method",
    title: "3. Jak se správně měřit",
    blocks: [
      h("Před měřením"),
      list(
        "Měřte se ve stejnou denní dobu, ideálně ráno nebo v klidné části dne.",
        "Alespoň 2 hodiny předem vynechte těžké jídlo, kávu, nikotin a náročný pohyb; alkohol vynechte ten den úplně.",
        "Navlhčete elektrody pásu a utáhněte jej tak, aby se při dýchání neposouval.",
        "Posaďte se vzpřímeně s opřenými zády, chodidla na zemi, ruce volně. Polohu během testu neměňte.",
        "Před zahájením 3–5 minut klidně seďte, aby se tep ustálil.",
      ),
      h("Během měření"),
      list(
        "Nadechujte nosem, vydechujte nosem nebo lehce sevřenými rty. Dýchejte do břicha.",
        "Dýchejte pomalu, ale ne zhluboka. Pacer určuje tempo, ne objem. Příliš hluboké dýchání vede k hyperventilaci (závrať, brnění prstů, tlak v hlavě) – v tom případě dýchejte mělčeji, nebo test ukončete.",
        "Přechody mezi nádechem a výdechem dělejte plynule, bez zadržování a bez trhnutí.",
        "Nemluvte, nehýbejte se, nepolykejte zbytečně a nekašlete – každý pohyb se v tepu projeví.",
        "V přestávkách dýchejte volně vlastním tempem a nevstávejte.",
      ),
      h("Po měření"),
      list(
        "Podívejte se na kvalitu signálu a upozornění u výsledku. Tempa s nízkou kvalitou zopakujte.",
        "Vyjde-li kandidát na okraji testovaného rozsahu, rozšiřte rozsah tímto směrem a měřte znovu.",
        "Test zopakujte ve 2–3 různých dnech. Shodují-li se výsledky do ±0,5 dechu/min, lze odhad považovat za stabilní.",
      ),
      p("Při onemocnění srdce, plic, v těhotenství nebo při užívání léků ovlivňujících tep se o vhodnosti pomalého řízeného dýchání poraďte s lékařem."),
    ],
  },
  {
    id: "protocol",
    title: "4. Jak nastavit protokol: délka úseku a pauzy",
    blocks: [
      p("Každé testované tempo je jedna epocha. Skládá se z adaptační fáze (do výpočtu se nepočítá) a analytické fáze (z ní se počítá vše). Mezi epochami je přestávka."),
      h("Analytická fáze: doporučeno 150–180 s, minimum 90 s"),
      p("Délka analytické fáze T rozhoduje o dvou věcech. První je počet dechových cyklů – amplituda, pravidelnost i fáze se počítají z jednotlivých cyklů:"),
      formula("počet cyklů = T [s] × tempo / 60\n\nT = 120 s, tempo 4,5 →  9 cyklů\nT = 150 s, tempo 4,5 → 11 cyklů\nT = 180 s, tempo 4,5 → 13 cyklů"),
      p("Epocha se do výběru zařadí až od 5 platných cyklů; pro vysokou spolehlivost jich aplikace žádá alespoň 10. Rozhoduje nejpomalejší tempo v protokolu."),
      p("Druhá je rozlišení spektra. Čím delší úsek, tím užší vrchol ve spektru a tím přesněji se odliší dechová vlna od ostatního kolísání tepu:"),
      formula("Δf ≈ 1,44 / T\n(šířka hlavního laloku Hannova okna)\n\nT =  90 s → 0,016 Hz  ≈ 0,96 dechu/min\nT = 120 s → 0,012 Hz  ≈ 0,72 dechu/min\nT = 150 s → 0,0096 Hz ≈ 0,58 dechu/min\nT = 180 s → 0,0080 Hz ≈ 0,48 dechu/min"),
      p("Pod 90 s aplikace zobrazí varování, pod 60 s použitelného záznamu epochu z výběru vyřadí. Nad 180 s už přesnost roste pomalu a přibývá únavy."),
      h("Adaptační fáze: 30–60 s"),
      p("Po změně tempa trvá několik dechů, než se tep na nový rytmus naladí. Tento přechod by zkreslil amplitudu i spektrum, proto se z výpočtu vynechává. Počítejte alespoň se 3–5 dechy, u nejpomalejších temp raději 60 s."),
      h("Přestávka mezi epochami: 60–120 s"),
      p("Přestávka nechá odeznít vliv předchozího tempa a brání tomu, aby se chyby z únavy nebo mírné hyperventilace přenášely do další epochy. Kratší než 60 s nedoporučujeme. Po posledním tempu přestávka není potřeba."),
      h("Další pravidla, která ovlivňují výpočet"),
      list(
        "Stejně dlouhé epochy. Výkon ve spektru i počet cyklů závisí na délce úseku. Liší-li se analytické fáze 1,5× a více, aplikace sníží spolehlivost odhadu.",
        "Rozsah a krok temp. Pro první test 4,5–7,0 dechu/min po 0,5. Kandidát nesmí ležet na okraji rozsahu. Ve druhém testu můžete okolí kandidáta projít jemněji po 0,25.",
        "Alespoň 4–5 temp. Skóre vzniká porovnáním epoch mezi sebou; se dvěma tempy je porovnání slabé, s jedním žádné.",
        "Pořadí. Při opakování testu pořadí temp změňte, aby výsledek neovlivnila únava ke konci testu.",
        "Poměr nádechu a výdechu. Držte stejný pro všechna tempa, obvykle 40 : 60. Zádrže nechte nulové nebo velmi krátké.",
      ),
      h("Doporučené nastavení"),
      formula("tempa:     7,0 6,5 6,0 5,5 5,0 4,5\nepocha:    210 s\n           (adaptace 45 + analýza 165)\npřestávka: 90 s\ncelý test: 6 × 210 + 5 × 90 s\n           = 28,5 min"),
      p("Kratší varianta pro orientační test: epocha 150 s (adaptace 30 s + analýza 120 s), přestávka 60 s, celkem asi 20 minut."),
    ],
  },
  {
    id: "math",
    title: "5. Co aplikace počítá krok po kroku",
    blocks: [
      h("Krok 1 – Příjem dat z pásu"),
      p("Pás posílá RR intervaly standardní službou Bluetooth Heart Rate (0x180D, charakteristika 0x2A37) v jednotkách 1/1024 s. V jednom paketu jich může být několik."),
      formula("RR [ms] = hodnota × 1000 / 1024\nprvní paket: poslední stah\n             = čas příjmu paketu\ndalší stahy: čas_i = čas_(i−1) + RR_i"),
      p("Časová osa se skládá z RR intervalů samotných, ne z nepravidelných okamžiků příjmu paketů. Rozejde-li se s časem příjmu o více než 2,5 s (výpadek spojení), znovu se ukotví. Surové hodnoty se ukládají beze změny a nikdy se nepřepisují."),
      h("Krok 2 – Rozdělení na epochy"),
      p("Každý stah se přiřadí k epoše a k její fázi (adaptace, analýza, přestávka). Dál se počítá jen s analytickou fází každé epochy."),
      h("Krok 3 – Kontrola a oprava chybných stahů"),
      p("Každý interval se porovná se svým okolím:"),
      formula("ref_i = medián(RR[i−2], RR[i−1],\n              RR[i+1], RR[i+2])\nodchylka_i = |RR_i − ref_i| / ref_i"),
      list(
        "Mimo rozsah: RR < 300 ms nebo RR > 2000 ms.",
        "Chybějící stah: RR ≈ 2× nebo 3× ref. Interval se rozdělí na 2 nebo 3 stejné stahy, takže délka záznamu i počet stahů zůstanou zachovány.",
        "Falešný nebo předčasný stah: RR < 0,55 × ref, případně krátký interval následovaný dlouhým.",
        "Náhlý skok: odchylka nad 20 %. Při silném dechovém kolísání tepu se práh zvedá až na 30 %, ale jen pokud stah zapadá do hladké vlny:",
      ),
      formula("rozkmit = (P90 − P10) / medián\n          (okolí ±10 stahů)\npráh = 20 %      při rozkmitu ≤ 15 %\npráh = 20–30 %   při rozkmitu 15–30 %\npráh = 30 %      při rozkmitu ≥ 30 %"),
      p("Ostatní chybné stahy se nahradí interpolací ze sousedů. Kvalita epochy:"),
      formula("kvalita = 100\n − min(60; 3,5 × artefakty [%])\n − 0,7 × (100 − úplnost [%])\n − min(30; 12 × počet výpadků)"),
      p("Epocha se do výběru zařadí, když má kvalitu ≥ 60, nejvýše 15 % artefaktů, alespoň 60 s použitelného záznamu a alespoň 5 platných dechových cyklů."),
      h("Krok 4 – Základní ukazatele variability"),
      formula("průměrný tep = 60000 / průměr(RR)\nSDNN  = √(Σ(RR_i − průměr)² / (N−1))\nRMSSD = √(Σ(RR_(i+1) − RR_i)² / (N−1))"),
      p("Tyto hodnoty se zobrazují pro orientaci, do skóre nevstupují."),
      h("Krok 5 – Amplituda kolísání tepu"),
      p("Okamžitý tep (60000 / RR) se převede na rovnoměrnou řadu po 0,25 s. Na vyhlazené křivce (klouzavý průměr přes ¼ dechového cyklu) se hledají vrcholy jako maxima v okně ±35 % cyklu; dno je minimum mezi dvěma vrcholy."),
      formula("amplituda cyklu = tep_max − tep_min\ncyklus je platný, když jeho délka\n = délka cyklu paceru ± 30 %\n a neobsahuje mezeru v datech > 3 s\n\nvýsledek = medián amplitud\nCV = směr. odchylka / průměr × 100 %"),
      p("Z CV a podílu platných cyklů vzniká skóre pravidelnosti (0–100). Čím větší a stálejší amplituda, tím blíže je tempo rezonanci."),
      h("Krok 6 – Fázová koherence tepu s pacerem"),
      p("Průběh paceru p(t) se porovná s tepovou křivkou h(t) křížovou korelací pro posuny τ v rozsahu ±½ dechového cyklu. Tep se přiřazuje středu RR intervalu."),
      formula("r(τ) = Σ(p(t) − p̄)(h(t+τ) − h̄)\n       / √(Σ(p − p̄)² × Σ(h − h̄)²)\n\nkoherence = max r(τ)      (0 až 1)\nzpoždění  = τ s největším r\nfáze [°]  = 360 × zpoždění\n            / délka cyklu"),
      p("V rezonanci tep stoupá a klesá téměř současně s dechem, fáze je tedy blízko 0°. Protože se fáze měří vůči paceru a ne vůči skutečnému dechu, má ve skóre jen malou váhu. Pozastavené úseky se vynechávají."),
      h("Krok 7 – Spektrální analýza"),
      steps(
        "RR řada se lineárně převzorkuje na 4 Hz.",
        "Odečte se lineární trend.",
        "Celá analytická fáze se vynásobí Hannovým oknem.",
        "Rychlou Fourierovou transformací (FFT) se spočítá výkonové spektrum.",
      ),
      formula("w(n) = 0,5 × (1 − cos(2πn / (N−1)))\nPSD(f) = 2 × |FFT(x·w)|²\n         / (fs × Σw²)     [ms²/Hz]\n\nLF výkon = ∫PSD df, 0,04–0,15 Hz\nHF výkon = ∫PSD df, 0,15–0,40 Hz\nrozlišení Δf ≈ 1,44 / T"),
      p("V pásmu LF se najde nejvyšší vrchol; jeho poloha se zpřesní proložením paraboly třemi sousedními body. Dále se počítá výraznost vrcholu (poměr k mediánu pozadí v LF), jeho šířka v polovině výšky a stabilita polohy ve třech dílčích úsecích."),
      p("Při pomalém dýchání leží dechová vlna v pásmu LF (6 dechů/min = 0,1 Hz). V rezonanci je vrchol nejvyšší a nejužší."),
      h("Krok 8 – Skóre a výběr kandidáta"),
      p("Každé kritérium se převede na škálu 0–1. Amplituda, LF výkon, výška a výraznost vrcholu se porovnávají mezi epochami; ostatní kritéria mají pevnou škálu."),
      formula("porovnání epoch:\n n = (x − min) / (max − min)\nfázová koherence: n = koherence\nblízkost fáze 0°:\n n = koherence × (1 + cos(fáze)) / 2\npravidelnost:    n = skóre / 100\nstabilita cyklů: n = 1 − CV / 80 %\nkvalita signálu: n = kvalita / 100\nplatné cykly:    n = počet / 12\n\nskóre = 100 × Σ(váha × n) / Σ váha"),
      formula("amplituda tepu            22 %\nLF výkon                  15 %\nfázová koherence          12 %\nvýška LF vrcholu          10 %\nvýraznost LF vrcholu      10 %\npravidelnost kolísání      9 %\nstabilita cyklů            6 %\nkvalita signálu            6 %\nblízkost fáze k 0°         5 %\ndostatek platných cyklů    5 %"),
      p("Kandidátem je epocha s nejvyšším skóre mezi těmi, které prošly kontrolou kvality. Druhá v pořadí se uvádí pro srovnání."),
      h("Krok 9 – Spolehlivost odhadu"),
      formula("odstup = skóre kandidáta\n         − skóre druhého\n\nvysoká (±0,15): odstup ≥ 10,\n kvalita ≥ 85, ≥ 10 cyklů,\n stejně dlouhé epochy,\n kandidát není na okraji rozsahu\nnízká (±0,40): odstup < 4,\n nebo kvalita < 72,\n nebo nestejně dlouhé epochy\nnízká (±0,50): hodnotitelná\n je jen jedna epocha\nstřední (±0,25): ostatní případy"),
      p("Výsledek dále doplňují upozornění: kandidát na okraji rozsahu, vyřazené epochy, výpadky spojení nebo vysoký podíl artefaktů."),
      p("Starší měření se při otevření výsledku automaticky přepočítají aktuální metodou ze surových RR dat. Surová data se přitom nemění."),
    ],
  },
  {
    id: "references",
    title: "6. Odborná literatura",
    blocks: [
      p("Metody v aplikaci vycházejí z těchto prací. Konkrétní číselné prahy a váhy kritérií jsou však vlastním nastavením aplikace, nikoli hodnotami převzatými z jedné studie, a nebyly klinicky ověřeny."),
      h("Rezonanční frekvence a postup jejího stanovení"),
      list(
        "Lehrer PM, Vaschillo E, Vaschillo B. Resonant frequency biofeedback training to increase cardiac variability: rationale and manual for training. Applied Psychophysiology and Biofeedback. 2000;25(3):177–191. — postupné testování temp, princip protokolu.",
        "Vaschillo EG, Vaschillo B, Lehrer PM. Characteristics of resonance in heart rate variability stimulated by biofeedback. Applied Psychophysiology and Biofeedback. 2006;31(2):129–142. — amplituda kolísání tepu a fázový vztah dechu a tepu v rezonanci.",
        "Lehrer PM, Gevirtz R. Heart rate variability biofeedback: how and why does it work? Frontiers in Psychology. 2014;5:756. — fyziologický výklad rezonance a baroreflexu.",
        "Shaffer F, Meehan ZM. A practical guide to resonance frequency assessment for heart rate variability biofeedback. Frontiers in Neuroscience. 2020;14:570400. — kritéria výběru, délka úseků a přestávek.",
      ),
      h("Ukazatele variability a spektrální analýza"),
      list(
        "Task Force of the European Society of Cardiology and the North American Society of Pacing and Electrophysiology. Heart rate variability: standards of measurement, physiological interpretation, and clinical use. Circulation. 1996;93(5):1043–1065. — SDNN, RMSSD, pásma LF a HF, převzorkování.",
        "Shaffer F, Ginsberg JP. An overview of heart rate variability metrics and norms. Frontiers in Public Health. 2017;5:258. — přehled ukazatelů a jejich výklad.",
        "Harris FJ. On the use of windows for harmonic analysis with the discrete Fourier transform. Proceedings of the IEEE. 1978;66(1):51–83. — vlastnosti Hannova okna a rozlišení spektra.",
      ),
      h("Oprava chybných stahů"),
      list(
        "Lipponen JA, Tarvainen MP. A robust algorithm for heart rate variability time series artefact correction using novel beat classification. Journal of Medical Engineering & Technology. 2019;43(3):173–181. — rozlišení chybějících, nadbytečných a předčasných stahů; aplikace používá zjednodušenou obdobu.",
      ),
    ],
  },
];
