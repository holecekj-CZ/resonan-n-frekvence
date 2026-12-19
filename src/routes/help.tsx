import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

export const Route = createFileRoute("/help")({
  head: () => ({
    meta: [
      { title: "Nápověda | Rezonance HRV" },
      {
        name: "description",
        content:
          "K čemu aplikace slouží, jak se správně měřit, jak nastavit protokol a jak krok po kroku probíhá výpočet kandidátní rezonanční frekvence.",
      },
      { property: "og:title", content: "Nápověda | Rezonance HRV" },
      {
        property: "og:description",
        content:
          "Metodický postup měření, nastavení protokolu, matematika vyhodnocení a odborná literatura.",
      },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HelpPage,
});

function Formula({ children }: { children: ReactNode }) {
  return (
    <pre className="my-2 overflow-x-auto whitespace-pre-wrap rounded-md border border-border bg-muted/50 p-3 font-mono text-xs leading-relaxed text-foreground">
      {children}
    </pre>
  );
}

function Sub({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

const LIST = "list-disc space-y-1.5 pl-5";
const STEPS = "list-decimal space-y-1.5 pl-5";

function HelpPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="border-b border-border pb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Nápověda</h1>
        <p className="text-sm text-muted-foreground">
          Klepnutím na téma jej rozbalíte. Témata jdou za sebou tak, jak je budete potřebovat.
        </p>
      </div>

      <Accordion
        type="multiple"
        defaultValue={["purpose"]}
        className="rounded-lg border border-border bg-card px-4"
      >
        <AccordionItem value="purpose">
          <AccordionTrigger className="text-left text-base">
            1. K čemu aplikace slouží
          </AccordionTrigger>
          <AccordionContent className="space-y-4 text-sm leading-relaxed text-muted-foreground">
            <p>
              Aplikace hledá vaši{" "}
              <strong className="text-foreground">kandidátní rezonanční frekvenci dýchání</strong>:
              tempo pomalého dýchání (obvykle 4,5–7 dechů za minutu), při kterém se tep rozkmitá
              nejvíc a nejpravidelněji. Toto tempo se používá při nácviku HRV biofeedbacku a
              rezonančního dýchání.
            </p>
            <p>
              Během testu postupně dýcháte podle paceru několika tempy. Hrudní pás posílá intervaly
              mezi jednotlivými stahy srdce (RR intervaly) a aplikace pro každé tempo spočítá, jak
              silně a jak uspořádaně na něj tep odpovídá. Tempo s nejlepší odpovědí označí jako
              kandidáta.
            </p>
            <Sub title="Co výsledek není">
              <ul className={LIST}>
                <li>Není to lékařská diagnóza ani zdravotnický prostředek.</li>
                <li>
                  Aplikace neměří krevní tlak, takže přímo neměří baroreflexní citlivost. Rezonanci
                  odhaduje jen z odpovědi tepu.
                </li>
                <li>
                  Bez dechového senzoru aplikace neví, jak jste skutečně dýchali. Předpokládá, že
                  jste přesně sledovali pacer.
                </li>
                <li>
                  Jedno měření je odhad. Spolehlivý je až výsledek, který se zopakuje v různých
                  dnech.
                </li>
              </ul>
            </Sub>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="usage">
          <AccordionTrigger className="text-left text-base">
            2. Jak pracovat s aplikací
          </AccordionTrigger>
          <AccordionContent className="space-y-4 text-sm leading-relaxed text-muted-foreground">
            <ol className={STEPS}>
              <li>
                <strong className="text-foreground">Zařízení</strong> – nasaďte si hrudní pás a
                klepněte na{" "}
                <Link
                  to="/device"
                  className="font-medium text-primary underline-offset-2 hover:underline"
                >
                  Vyhledat a připojit HR senzor
                </Link>
                . Vyhovuje jakýkoli hrudní pás, který přes Bluetooth posílá RR intervaly (Polar,
                Garmin, Wahoo, Suunto a další). Počkejte, až se rozběhne živý graf a kvalita bude
                nad 70 %.
              </li>
              <li>
                <strong className="text-foreground">Protokoly</strong> – zkontrolujte nebo upravte,
                která tempa se budou testovat a jak dlouho (viz téma 4).
              </li>
              <li>
                <strong className="text-foreground">Měření</strong> – vyberte protokol, typ paceru
                (kruh nebo křivka) a pokyny (zvuk, hlas, vibrace). Potvrďte bezpečnostní pokyny a
                zahajte měření. Test lze pozastavit, epochu opakovat nebo přeskočit a kdykoli
                ukončit – data se uloží.
              </li>
              <li>
                <strong className="text-foreground">Výsledek</strong> – po skončení se otevře
                vyhodnocení: kandidátní frekvence, spolehlivost odhadu, tabulka všech temp a grafy.
              </li>
              <li>
                <strong className="text-foreground">Historie</strong> – porovnání měření v čase a
                export surových dat do CSV a JSON.
              </li>
            </ol>
            <Sub title="Praktické poznámky">
              <ul className={LIST}>
                <li>
                  Připojení pásu funguje v prohlížeči Chrome nebo Edge (Android, Windows, macOS). Na
                  iPhonu nefunguje.
                </li>
                <li>
                  Data se ukládají jen v tomto prohlížeči a zařízení. Důležitá měření si exportujte.
                </li>
                <li>
                  Během měření nechte obrazovku zapnutou a aplikaci v popředí, telefon mějte do 2 m
                  od pásu.
                </li>
                <li>
                  Když se měření nečekaně přeruší (zavřená karta), nabídne aplikace při příštím
                  otevření jeho uložení.
                </li>
              </ul>
            </Sub>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="method">
          <AccordionTrigger className="text-left text-base">
            3. Jak se správně měřit
          </AccordionTrigger>
          <AccordionContent className="space-y-4 text-sm leading-relaxed text-muted-foreground">
            <Sub title="Před měřením">
              <ul className={LIST}>
                <li>Měřte se ve stejnou denní dobu, ideálně ráno nebo v klidné části dne.</li>
                <li>
                  Alespoň 2 hodiny předem vynechte těžké jídlo, kávu, nikotin a náročný pohyb;
                  alkohol vynechte ten den úplně.
                </li>
                <li>Navlhčete elektrody pásu a utáhněte jej tak, aby se při dýchání neposouval.</li>
                <li>
                  Posaďte se vzpřímeně s opřenými zády, chodidla na zemi, ruce volně. Polohu během
                  testu neměňte.
                </li>
                <li>Před zahájením 3–5 minut klidně seďte, aby se tep ustálil.</li>
              </ul>
            </Sub>
            <Sub title="Během měření">
              <ul className={LIST}>
                <li>
                  Nadechujte nosem, vydechujte nosem nebo lehce sevřenými rty. Dýchejte do břicha.
                </li>
                <li>
                  Dýchejte <strong className="text-foreground">pomalu, ale ne zhluboka</strong>.
                  Pacer určuje tempo, ne objem. Příliš hluboké dýchání vede k hyperventilaci
                  (závrať, brnění prstů, tlak v hlavě) – v tom případě dýchejte mělčeji, nebo test
                  ukončete.
                </li>
                <li>
                  Přechody mezi nádechem a výdechem dělejte plynule, bez zadržování a bez trhnutí.
                </li>
                <li>
                  Nemluvte, nehýbejte se, nepolykejte zbytečně a nekašlete – každý pohyb se v tepu
                  projeví.
                </li>
                <li>V přestávkách dýchejte volně vlastním tempem a nevstávejte.</li>
              </ul>
            </Sub>
            <Sub title="Po měření">
              <ul className={LIST}>
                <li>
                  Podívejte se na kvalitu signálu a varování u výsledku. Epochy s nízkou kvalitou
                  zopakujte.
                </li>
                <li>
                  Vyjde-li kandidát na okraji testovaného rozsahu, rozšiřte rozsah tímto směrem a
                  měřte znovu.
                </li>
                <li>
                  Test zopakujte ve 2–3 různých dnech. Shodují-li se výsledky do ±0,5 dechu/min, lze
                  odhad považovat za stabilní.
                </li>
              </ul>
            </Sub>
            <p className="rounded-md border border-border bg-muted/40 p-3 text-xs">
              Při onemocnění srdce, plic, v těhotenství nebo při užívání léků ovlivňujících tep se o
              vhodnosti pomalého řízeného dýchání poraďte s lékařem.
            </p>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="protocol">
          <AccordionTrigger className="text-left text-base">
            4. Jak nastavit protokol: délka úseku a pauzy
          </AccordionTrigger>
          <AccordionContent className="space-y-4 text-sm leading-relaxed text-muted-foreground">
            <p>
              Každé testované tempo je jedna <strong className="text-foreground">epocha</strong>.
              Skládá se z adaptační fáze (do výpočtu se nepočítá) a analytické fáze (z ní se počítá
              vše). Mezi epochami je přestávka.
            </p>

            <Sub title="Analytická fáze: doporučeno 150–180 s, minimum 90 s">
              <p>Délka analytické fáze T rozhoduje o dvou věcech.</p>
              <p>
                <strong className="text-foreground">Počet dechových cyklů.</strong> Amplituda,
                pravidelnost i fáze se počítají z jednotlivých cyklů:
              </p>
              <Formula>{`počet cyklů = T [s] × tempo [dechy/min] / 60

T = 120 s, tempo 4,5  →  9 cyklů
T = 150 s, tempo 4,5  →  11 cyklů
T = 180 s, tempo 4,5  →  13 cyklů`}</Formula>
              <p>
                Epocha se do výběru zařadí až od 5 platných cyklů; pro vysokou spolehlivost jich
                aplikace žádá alespoň 10. Rozhoduje nejpomalejší tempo v protokolu.
              </p>
              <p>
                <strong className="text-foreground">Rozlišení spektra.</strong> Čím delší úsek, tím
                užší vrchol ve spektru a tím přesněji se odliší dechová vlna od ostatního kolísání
                tepu:
              </p>
              <Formula>{`Δf ≈ 1,44 / T        (šířka hlavního laloku Hannova okna)

T =  90 s  →  0,016 Hz  ≈ 0,96 dechu/min
T = 120 s  →  0,012 Hz  ≈ 0,72 dechu/min
T = 150 s  →  0,0096 Hz ≈ 0,58 dechu/min
T = 180 s  →  0,0080 Hz ≈ 0,48 dechu/min`}</Formula>
              <p>
                Pod 90 s aplikace zobrazí varování, pod 60 s použitelného záznamu epochu z výběru
                vyřadí. Nad 180 s už přesnost roste pomalu a přibývá únavy.
              </p>
            </Sub>

            <Sub title="Adaptační fáze: 30–60 s">
              <p>
                Po změně tempa trvá několik dechů, než se tep na nový rytmus naladí. Tento přechod
                by zkreslil amplitudu i spektrum, proto se z výpočtu vynechává. Počítejte alespoň se
                3–5 dechy, u nejpomalejších temp raději 60 s.
              </p>
            </Sub>

            <Sub title="Přestávka mezi epochami: 60–120 s">
              <p>
                Přestávka nechá odeznít vliv předchozího tempa a brání tomu, aby se chyby z únavy
                nebo mírné hyperventilace přenášely do další epochy. Kratší než 60 s nedoporučujeme.
                Po posledním tempu přestávka není potřeba.
              </p>
            </Sub>

            <Sub title="Další pravidla, která ovlivňují výpočet">
              <ul className={LIST}>
                <li>
                  <strong className="text-foreground">Stejně dlouhé epochy.</strong> Výkon ve
                  spektru i počet cyklů závisí na délce úseku. Liší-li se analytické fáze 1,5× a
                  více, aplikace sníží spolehlivost odhadu.
                </li>
                <li>
                  <strong className="text-foreground">Rozsah a krok temp.</strong> Pro první test
                  4,5–7,0 dechu/min po 0,5. Kandidát nesmí ležet na okraji rozsahu. Ve druhém testu
                  můžete okolí kandidáta projít jemněji po 0,25.
                </li>
                <li>
                  <strong className="text-foreground">Alespoň 4–5 temp.</strong> Skóre vzniká
                  porovnáním epoch mezi sebou; se dvěma tempy je porovnání slabé, s jedním žádné.
                </li>
                <li>
                  <strong className="text-foreground">Pořadí.</strong> Při opakování testu pořadí
                  temp změňte (sestupně, vzestupně, náhodně), aby výsledek neovlivnila únava ke
                  konci testu.
                </li>
                <li>
                  <strong className="text-foreground">Poměr nádechu a výdechu.</strong> Držte stejný
                  pro všechna tempa, obvykle 40 : 60. Zádrže nechte nulové nebo velmi krátké.
                </li>
              </ul>
            </Sub>

            <Sub title="Doporučené nastavení">
              <Formula>{`tempa:            7,0  6,5  6,0  5,5  5,0  4,5 dechu/min
epocha celkem:    210 s  (adaptace 45 s + analýza 165 s)
přestávka:        90 s
celý test:        6 × 210 s + 5 × 90 s = 28,5 min`}</Formula>
              <p>
                Kratší varianta pro orientační test: epocha 150 s (adaptace 30 s + analýza 120 s),
                přestávka 60 s, celkem asi 20 minut.
              </p>
            </Sub>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="math">
          <AccordionTrigger className="text-left text-base">
            5. Co aplikace počítá krok po kroku
          </AccordionTrigger>
          <AccordionContent className="space-y-5 text-sm leading-relaxed text-muted-foreground">
            <Sub title="Krok 1 – Příjem dat z pásu">
              <p>
                Pás posílá RR intervaly standardní službou Bluetooth Heart Rate (0x180D,
                charakteristika 0x2A37) v jednotkách 1/1024 s. V jednom paketu jich může být
                několik.
              </p>
              <Formula>{`RR [ms] = hodnota × 1000 / 1024
první paket: poslední stah = čas příjmu paketu
další stahy: čas_i = čas_{i−1} + RR_i`}</Formula>
              <p>
                Časová osa se tedy skládá z RR intervalů samotných, ne z nepravidelných okamžiků
                příjmu paketů. Rozejde-li se s časem příjmu o více než 2,5 s (výpadek spojení),
                znovu se ukotví. Surové hodnoty se ukládají beze změny a nikdy se nepřepisují.
              </p>
            </Sub>

            <Sub title="Krok 2 – Rozdělení na epochy">
              <p>
                Každý stah se přiřadí k epoše a k její fázi (adaptace, analýza, přestávka). Dál se
                počítá jen s analytickou fází každé epochy.
              </p>
            </Sub>

            <Sub title="Krok 3 – Kontrola a oprava chybných stahů">
              <p>Každý interval se porovná se svým okolím:</p>
              <Formula>{`ref_i = medián( RR[i−2], RR[i−1], RR[i+1], RR[i+2] )
odchylka_i = |RR_i − ref_i| / ref_i × 100 %`}</Formula>
              <ul className={LIST}>
                <li>Mimo rozsah: RR &lt; 300 ms nebo RR &gt; 2000 ms.</li>
                <li>
                  Chybějící stah: RR ≈ 2× nebo 3× ref. Interval se rozdělí na 2 nebo 3 stejné stahy,
                  takže délka záznamu i počet stahů zůstanou zachovány.
                </li>
                <li>
                  Falešný nebo předčasný stah: RR &lt; 0,55 × ref, případně krátký interval
                  následovaný dlouhým.
                </li>
                <li>
                  Náhlý skok: odchylka nad 20 %. Při silném dechovém kolísání tepu se práh zvedá až
                  na 30 %, ale jen pokud stah zapadá do hladké vlny:
                </li>
              </ul>
              <Formula>{`rozkmit = (P90 − P10) / medián × 100 %     (okolí ±10 stahů)
práh = 20 %                  při rozkmitu ≤ 15 %
práh = 20 až 30 % lineárně   při rozkmitu 15–30 %
práh = 30 %                  při rozkmitu ≥ 30 %`}</Formula>
              <p>Ostatní chybné stahy se nahradí interpolací ze sousedů. Kvalita epochy:</p>
              <Formula>{`kvalita = 100 − min(60; 3,5 × podíl artefaktů [%])
              − 0,7 × (100 − úplnost záznamu [%])
              − min(30; 12 × počet výpadků spojení)`}</Formula>
              <p>
                Epocha se do výběru zařadí, když má kvalitu ≥ 60, nejvýše 15 % artefaktů, alespoň 60
                s použitelného záznamu a alespoň 5 platných dechových cyklů.
              </p>
            </Sub>

            <Sub title="Krok 4 – Základní ukazatele variability">
              <Formula>{`průměrný tep = 60000 / průměr(RR)
SDNN  = √( Σ (RR_i − průměr)² / (N − 1) )
RMSSD = √( Σ (RR_{i+1} − RR_i)² / (N − 1) )`}</Formula>
              <p>Tyto hodnoty se zobrazují pro orientaci, do skóre nevstupují.</p>
            </Sub>

            <Sub title="Krok 5 – Amplituda kolísání tepu (peak-to-trough)">
              <p>
                Okamžitý tep (60000 / RR) se převede na rovnoměrnou řadu po 0,25 s. Na vyhlazené
                křivce (klouzavý průměr přes ¼ dechového cyklu) se hledají vrcholy jako maxima v
                okně ±35 % cyklu; dno je minimum mezi dvěma vrcholy.
              </p>
              <Formula>{`amplituda cyklu = tep_max − tep_min     (z téměř nevyhlazeného signálu)
cyklus je platný, když jeho délka = délka cyklu paceru ± 30 %
                  a neobsahuje mezeru v datech > 3 s

výsledek epochy = medián amplitud platných cyklů
variační koeficient CV = směr. odchylka amplitud / průměr × 100 %`}</Formula>
              <p>
                Z CV a podílu platných cyklů vzniká skóre pravidelnosti (0–100). Čím větší a
                stálejší amplituda, tím blíže je tempo rezonanci.
              </p>
            </Sub>

            <Sub title="Krok 6 – Fázová koherence tepu s pacerem">
              <p>
                Průběh paceru p(t) se porovná s tepovou křivkou h(t) křížovou korelací pro posuny τ
                v rozsahu ±½ dechového cyklu. Tep se přiřazuje středu RR intervalu.
              </p>
              <Formula>{`r(τ) = Σ (p(t) − p̄)(h(t+τ) − h̄) / √( Σ(p − p̄)² × Σ(h − h̄)² )

koherence = max r(τ)                  (0 až 1)
zpoždění  = τ, při kterém je r největší
fáze [°]  = 360 × zpoždění / délka cyklu`}</Formula>
              <p>
                V rezonanci tep stoupá a klesá téměř současně s dechem, fáze je tedy blízko 0°.
                Protože se fáze měří vůči paceru a ne vůči skutečnému dechu, má ve skóre jen malou
                váhu. Pozastavené úseky se vynechávají.
              </p>
            </Sub>

            <Sub title="Krok 7 – Spektrální analýza">
              <ol className={STEPS}>
                <li>RR řada se lineárně převzorkuje na 4 Hz.</li>
                <li>Odečte se lineární trend.</li>
                <li>Celá analytická fáze se vynásobí Hannovým oknem.</li>
                <li>Rychlou Fourierovou transformací (FFT) se spočítá výkonové spektrum.</li>
              </ol>
              <Formula>{`w(n) = 0,5 × (1 − cos(2πn / (N − 1)))
PSD(f) = 2 × |FFT(x·w)|² / (fs × Σ w²)        [ms²/Hz]

LF výkon = ∫ PSD(f) df   pro 0,04–0,15 Hz
HF výkon = ∫ PSD(f) df   pro 0,15–0,40 Hz
rozlišení Δf ≈ 1,44 × fs / N = 1,44 / T`}</Formula>
              <p>
                V pásmu LF se najde nejvyšší vrchol; jeho poloha se zpřesní proložením paraboly
                třemi sousedními body. Dále se počítá výraznost vrcholu (poměr k mediánu pozadí v
                LF), jeho šířka v polovině výšky a stabilita polohy ve třech dílčích úsecích.
              </p>
              <p>
                Při pomalém dýchání leží dechová vlna v pásmu LF (6 dechů/min = 0,1 Hz). V rezonanci
                je vrchol nejvyšší a nejužší.
              </p>
            </Sub>

            <Sub title="Krok 8 – Skóre a výběr kandidáta">
              <p>
                Každé kritérium se převede na škálu 0–1. Amplituda, LF výkon, výška a výraznost
                vrcholu se porovnávají mezi epochami; ostatní kritéria mají pevnou škálu.
              </p>
              <Formula>{`porovnání epoch:   n = (x − min) / (max − min)
fázová koherence:  n = koherence
blízkost fáze 0°:  n = koherence × (1 + cos(fáze)) / 2
pravidelnost:      n = skóre pravidelnosti / 100
stabilita cyklů:   n = 1 − CV / 80 %
kvalita signálu:   n = kvalita / 100
platné cykly:      n = počet / 12          (vše omezeno na 0–1)

skóre = 100 × Σ (váha_k × n_k) / Σ váha_k

amplituda tepu (peak-to-trough)   22 %
LF výkon                          15 %
fázová koherence                  12 %
výška LF vrcholu                  10 %
výraznost LF vrcholu              10 %
pravidelnost kolísání              9 %
stabilita cyklů                    6 %
kvalita signálu                    6 %
blízkost fáze k 0°                 5 %
dostatek platných cyklů            5 %`}</Formula>
              <p>
                Kandidátem je epocha s nejvyšším skóre mezi těmi, které prošly kontrolou kvality.
                Druhá v pořadí se uvádí pro srovnání.
              </p>
            </Sub>

            <Sub title="Krok 9 – Spolehlivost odhadu">
              <Formula>{`odstup = skóre kandidáta − skóre druhého v pořadí

vysoká  (±0,15): odstup ≥ 10, kvalita ≥ 85, ≥ 10 platných cyklů,
                 stejně dlouhé epochy, kandidát není na okraji rozsahu
nízká   (±0,40): odstup < 4, nebo kvalita < 72, nebo nestejně dlouhé epochy
nízká   (±0,50): hodnotitelná je jen jedna epocha
střední (±0,25): ostatní případy`}</Formula>
              <p>
                Výsledek dále doplňují varování: kandidát na okraji rozsahu, vyřazené epochy,
                výpadky spojení nebo vysoký podíl artefaktů.
              </p>
            </Sub>

            <p className="rounded-md border border-border bg-muted/40 p-3 text-xs">
              Starší měření se při otevření výsledků automaticky přepočítají aktuální metodou ze
              surových RR dat. Surová data se přitom nemění.
            </p>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="references" className="border-b-0">
          <AccordionTrigger className="text-left text-base">6. Odborná literatura</AccordionTrigger>
          <AccordionContent className="space-y-4 text-sm leading-relaxed text-muted-foreground">
            <p>
              Metody v aplikaci vycházejí z těchto prací. Konkrétní číselné prahy a váhy kritérií
              jsou však vlastním nastavením aplikace, nikoli hodnotami převzatými z jedné studie, a
              nebyly klinicky ověřeny.
            </p>
            <Sub title="Rezonanční frekvence a postup jejího stanovení">
              <ul className={LIST}>
                <li>
                  Lehrer PM, Vaschillo E, Vaschillo B. Resonant frequency biofeedback training to
                  increase cardiac variability: rationale and manual for training.{" "}
                  <em>Applied Psychophysiology and Biofeedback</em>. 2000;25(3):177–191. — postupné
                  testování temp, princip protokolu.
                </li>
                <li>
                  Vaschillo EG, Vaschillo B, Lehrer PM. Characteristics of resonance in heart rate
                  variability stimulated by biofeedback.{" "}
                  <em>Applied Psychophysiology and Biofeedback</em>. 2006;31(2):129–142. — amplituda
                  kolísání tepu a fázový vztah dechu a tepu v rezonanci.
                </li>
                <li>
                  Lehrer PM, Gevirtz R. Heart rate variability biofeedback: how and why does it
                  work? <em>Frontiers in Psychology</em>. 2014;5:756. — fyziologický výklad
                  rezonance a baroreflexu.
                </li>
                <li>
                  Shaffer F, Meehan ZM. A practical guide to resonance frequency assessment for
                  heart rate variability biofeedback. <em>Frontiers in Neuroscience</em>.
                  2020;14:570400. — kritéria výběru (amplituda, LF výkon, výška a tvar LF vrcholu,
                  fáze), délka úseků a přestávek.
                </li>
              </ul>
            </Sub>
            <Sub title="Ukazatele variability a spektrální analýza">
              <ul className={LIST}>
                <li>
                  Task Force of the European Society of Cardiology and the North American Society of
                  Pacing and Electrophysiology. Heart rate variability: standards of measurement,
                  physiological interpretation, and clinical use. <em>Circulation</em>.
                  1996;93(5):1043–1065. — SDNN, RMSSD, pásma LF a HF, převzorkování.
                </li>
                <li>
                  Shaffer F, Ginsberg JP. An overview of heart rate variability metrics and norms.{" "}
                  <em>Frontiers in Public Health</em>. 2017;5:258. — přehled ukazatelů a jejich
                  výklad.
                </li>
                <li>
                  Harris FJ. On the use of windows for harmonic analysis with the discrete Fourier
                  transform. <em>Proceedings of the IEEE</em>. 1978;66(1):51–83. — vlastnosti
                  Hannova okna a rozlišení spektra.
                </li>
              </ul>
            </Sub>
            <Sub title="Oprava chybných stahů">
              <ul className={LIST}>
                <li>
                  Lipponen JA, Tarvainen MP. A robust algorithm for heart rate variability time
                  series artefact correction using novel beat classification.{" "}
                  <em>Journal of Medical Engineering &amp; Technology</em>. 2019;43(3):173–181. —
                  rozlišení chybějících, nadbytečných a předčasných stahů; aplikace používá
                  zjednodušenou obdobu.
                </li>
              </ul>
            </Sub>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  );
}
