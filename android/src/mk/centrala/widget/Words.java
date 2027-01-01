package mk.centrala.widget;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.MatchResult;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * What a sentence says about its task: the day, the hour, the area, and what is left is the title. The same words as
 * parseSpoken in Centrala's index.html, in the same order: what changes there changes here too, and
 * android/test/words.mjs tries both with the same sentences. The phone does it by itself, so it works with no signal.
 *
 * What is chosen by hand counts more than what is said. A word that is then good for nothing stays in the title:
 * "подготви понуда за утре", for today.
 */
final class Words {
  /** chosen by hand; null is not chosen. Without an hour is "" */
  static final class Hand { LocalDate day; String time, area; Boolean star; }

  String title = "", time, area;                 // null: there is none
  LocalDate day;
  boolean star;
  /** where in the text: what was understood, and what was said but is chosen otherwise by hand. Both leave the title. */
  final List<int[]> used = new ArrayList<>(), over = new ArrayList<>();

  private static final String PRIO = "важно|итно|important|urgent|priority";
  private static final String[][] AREAS = {      // its name, which is a tag when it is said last; and the words that point to it
    { "elaks", "елакс|elaks", "камера|камери|аларм|аларми|алармна|монтажа|camera|cameras|alarm|alarms" },
    { "apts", "станови|apartments|apts", "стан|станот|апартман|апартмани|гостин|гости|apartment|guest|guests" },
    { "work", "работа|работно|work", "состанок|scrum|sprint|meeting" },
    { "personal", "лично|приватно|personal|private", "" },
  };
  private static final Pattern HANGS = Pattern.compile(" (?:the|a|an|to|and|of|at|in|on|for|from|with|after|before|my|our|this|that|all|на|во|го|ја|ги|се|од|до|за|со|по|при|кон|пред|му|ми|и|оваа|таа|нашата|мојата|сите)$", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
  private static final String TO = "(?:(?:за|до|од|for|by|until|till|from) )?", EVE = "(?: (вечер|night))?";
  private static final String[] DAYS = { "понеделник|monday", "вторник|tuesday", "среда|wednesday", "четврток|thursday", "петок|friday", "сабота|saturday", "недела|sunday" };
  private static final List<String> MONTHS = Arrays.asList("јануари|january", "февруари|february", "март|march", "април|april", "мај|may", "јуни|june",
      "јули|july", "август|august", "септември|september", "октомври|october", "ноември|november", "декември|december");
  private static final String TH = "(?:\\.|-?(?:ви|ри|ти|ми)|th|st|nd|rd)?", NAMED = "(" + String.join("|", MONTHS) + ")";
  private static final String MORNING = "наутро|утринава|сабајле|morning", PART = "(?:\\s*(am|pm|a\\.m|p\\.m|часот|час|ч|h))?", IN = "(?:in the |this )?";
  private static final List<String> NUM = Arrays.asList("", "еден|една|one", "два|две|two", "три|three", "четири|four", "пет|five", "шест|six", "седум|seven", "осум|eight", "девет|nine", "десет|ten", "единаесет|eleven", "дванаесет|twelve");
  private static final int USED = 0, OVER = 1, STAYS = 2;

  private final String text;
  private final StringBuilder left;              // the title, when all that leaves it has left
  private String s;                              // what is read: no commas, no full stops, and blank where it was understood

  /**
   * now: when it is said. heard: with the microphone, where nobody has written the "5:30".
   * areas: the ones this person has; null: all of them.
   */
  Words(String raw, LocalDateTime now, boolean heard, Hand hand, Collection<String> areas) {
    StringBuilder b = new StringBuilder(raw);
    for (int i = 0; i < b.length(); i++) { char c = b.charAt(i); if (Character.isWhitespace(c) || Character.isSpaceChar(c) || c == '\uFEFF') b.setCharAt(i, ' '); }
    text = b.toString();
    left = b;
    s = text.replaceAll("[,!?;·]|\\.(?= |$)", " ");
    String said = s;
    LocalDate today = now.toLocalDate();

    boolean starred = has(PRIO, said);
    for (String[] a : AREAS) if (has(a[2].isEmpty() ? a[1] : a[1] + "|" + a[2], said)) { area = a[0]; break; }
    tags(hand, areas);
    star = hand.star != null ? hand.star : starred;
    if (areas != null && !areas.contains(area)) area = null;
    if (hand.area != null) area = hand.area;

    day(today, hand.day);
    hour(heard, hand.time, has(MORNING, said), eve || has("попладне|навечер|вечерва|afternoon|evening|tonight", said), now);

    title = left.toString().replaceAll(" +", " ").replaceAll(" ([.!?])(?= |$)", "$1").replaceAll("^[ ,.;:-]+|[ ,.;:-]+$", "");
    if (!title.isEmpty()) title = title.substring(0, 1).toUpperCase(Locale.ROOT) + title.substring(1);
  }

  private static final Map<String, Pattern> MADE = new ConcurrentHashMap<>();
  // whole words only, and with any number of spaces between them
  private static Pattern words(String body, String end) {
    return MADE.computeIfAbsent(body + end, (k) -> Pattern.compile("(?:^| )(?:" + body.replace(" ", " +") + ")" + end, Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE));
  }
  private static boolean has(String body, String in) { return words(body, "(?= |$)").matcher(in).find(); }
  private MatchResult find(String body) { Matcher m = words(body, "(?= |$)").matcher(s); return m.find() ? m.toMatchResult() : null; }
  private static boolean in(String names, String word) { return Arrays.asList(names.split("\\|")).contains(word.toLowerCase(Locale.ROOT)); }
  private static String blank(int n) { return String.format("%" + n + "s", ""); }

  /** it is understood, so it is not read a second time; as: whether it leaves the title as well */
  private void take(MatchResult m, int as) {
    int from = m.start(), to = m.end();
    if (to < text.length() && ",;".indexOf(text.charAt(to)) >= 0) to++;      // "утре, јави се": the comma goes with its word
    if (from == to) return;
    s = s.substring(0, from) + blank(to - from) + s.substring(to);
    if (as == STAYS) return;
    left.replace(from, to, blank(to - from));
    while (text.charAt(from) == ' ') from++;
    while (to > from && text.charAt(to - 1) == ' ') to--;
    (as == USED ? used : over).add(new int[] { from, to });
  }

  // Said last, an area's name is a tag, and it is the area that is meant: "однеси кабел елакс". Not so "купи леб по работа"
  private void tags(Hand hand, Collection<String> areas) {
    boolean tagged = false;
    for (int pass = 0; pass < 3; pass++) {
      boolean cut = false;
      for (int i = -1; i < AREAS.length && !cut; i++) {
        String of = i < 0 ? null : AREAS[i][0];
        Matcher m = words(i < 0 ? PRIO : AREAS[i][1], " *$").matcher(s);
        if (!m.find()) continue;
        String before = " " + s.substring(0, m.start()).trim();
        if (before.trim().split(" +").length < 2 || HANGS.matcher(before).find()) continue;
        if (of != null && !tagged) { area = of; tagged = true; }
        boolean good = of == null ? hand.star == null || hand.star : (hand.area == null || hand.area.equals(of)) && (areas == null || areas.contains(of));
        take(m.toMatchResult(), good ? USED : STAYS);
        cut = true;
      }
      if (!cut) break;
    }
  }

  private boolean eve;                           // an evening is meant: "утре вечер"
  private MatchResult of(String names) { MatchResult m = find(TO + "(?:" + names + ")" + EVE); eve = m != null && m.group(1) != null; return m; }
  private void day(LocalDate today, LocalDate hand) {
    MatchResult m;
    LocalDate d = null;
    boolean bound = false;
    if ((m = of("задутре|(?:the )?day after tomorrow")) != null) d = today.plusDays(2);
    else if ((m = of("утре|tomorrow")) != null) d = today.plusDays(1);
    else if ((m = of("денес|денеска|вечерва|today|tonight")) != null) d = today;
    else if ((m = of("следната недела|next week")) != null) d = today.plusDays(7);
    else for (int i = 0; i < 7 && d == null; i++) {
      int n = (i + 6) % 7;                       // from Sunday on, as there
      if ((m = of("(?:во |на |on )?(?:овој |оваа |следниот |следната |this |next )?(?:" + DAYS[n] + ")")) == null) continue;
      int add = (n + 1 - today.getDayOfWeek().getValue() + 7) % 7;
      d = today.plusDays(add == 0 ? 7 : add);    // always the next one
    }
    if (d == null) {                             // "на 5", "15 февруари", "на 15.02": the next such day, today included
      bound = true;
      if ((m = find(TO + "(?:на |on the |on )?(\\d{1,2})" + TH + "(?: of)? " + NAMED)) != null) d = next(today, m.group(1), month(m.group(2)));
      if (d == null && (m = find(TO + "(?:on )?" + NAMED + " (\\d{1,2})" + TH)) != null) d = next(today, m.group(2), month(m.group(1)));
      if (d == null && (m = find("(?:на|on) (\\d{1,2})[./-](\\d{1,2})")) != null) d = next(today, m.group(1), Integer.parseInt(m.group(2)));
      if (d == null && (m = find("(?:на|on the|on) (\\d{1,2})" + TH)) != null) d = next(today, m.group(1), -1);
    }
    day = hand != null ? hand : d;
    if (d == null) return;
    take(m, d.equals(day) ? USED : bound || find0("^ *(?:за|до|од|for|by|until|till|from) ", m.group()) ? STAYS : OVER);
  }
  private static boolean find0(String pattern, String in) { return Pattern.compile(pattern, Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE).matcher(in).find(); }
  private static int month(String name) { for (int i = 0; i < 12; i++) if (in(MONTHS.get(i), name)) return i + 1; return 0; }
  private static LocalDate next(LocalDate today, String day, int month) {
    int n = Integer.parseInt(day);
    for (int i = 0; i < 60; i++) {
      YearMonth y = YearMonth.from(today).plusMonths(i);
      if (n < 1 || n > y.lengthOfMonth() || month >= 0 && y.getMonthValue() != month || y.atDay(n).isBefore(today)) continue;
      return y.atDay(n);
    }
    return null;
  }

  private void hour(boolean heard, String hand, boolean early, boolean late, LocalDateTime now) {
    MatchResult asks = find("потсети ме|потсети|remind me(?: to)?|reminder");
    if (asks != null) take(asks, hand != null && hand.isEmpty() ? STAYS : USED);
    String t = null;
    MatchResult m = find("(?:во|в|at|@)?\\s*(\\d{1,2})[:.](\\d{2})" + PART);
    if (m != null) t = at(m.group(1), m.group(2), m.group(3), !heard || m.group(1).charAt(0) == '0', early, late);
    if (t == null && (m = find("(?:во|at) (\\d{1,2}|" + String.join("|", NUM.subList(1, 13)) + ")(?: и (пол|половина|\\d{2}))?" + PART)) != null) t = at(m.group(1), m.group(2), m.group(3), false, early, late);
    List<MatchResult> say = new ArrayList<>();
    if (t != null) { say.add(m); hide(m); }
    MatchResult am = part(MORNING, say), noon = part("попладне|afternoon", say), pm = part("навечер|evening", say);
    if (t == null) t = am != null ? "08:00" : noon != null ? "15:00" : pm != null || eve ? "19:00" : null;
    for (MatchResult x : say) take(x, hand == null || hand.equals(t) ? USED : hand.isEmpty() ? STAYS : OVER);
    if (hand != null) time = hand.isEmpty() ? null : hand;
    else if (t != null) time = t;
    else if (asks != null) {
      LocalDateTime n = now.atZone(ZoneId.systemDefault()).plusHours(1).toLocalDateTime().truncatedTo(ChronoUnit.HOURS);      // an hour from now
      time = day == null || day.equals(now.toLocalDate()) ? clock(n.getHour(), 0) : "09:00";
      if (day == null) day = n.toLocalDate();
    }
    if (time != null && day == null) day = now.toLocalDate();
  }
  private void hide(MatchResult m) { s = s.substring(0, m.start()) + blank(m.end() - m.start()) + s.substring(m.end()); }
  private MatchResult part(String names, List<MatchResult> say) { MatchResult m = find(IN + "(?:" + names + ")"); if (m != null) { say.add(m); hide(m); } return m; }
  private static String clock(int h, int m) { return String.format(Locale.US, "%02d:%02d", h, m); }
  private static String at(String hour, String min, String part, boolean written, boolean early, boolean late) {
    boolean number = Character.isDigit(hour.charAt(0));
    int h = number ? Integer.parseInt(hour) : 0, m = min == null ? 0 : Character.isDigit(min.charAt(0)) ? Integer.parseInt(min) : 30;
    for (int i = 1; i < 13 && !number; i++) if (in(NUM.get(i), hour)) h = i;
    String half = part == null ? "" : part.toLowerCase(Locale.ROOT).replace(".", "");
    if (h < 12 && (half.equals("pm") || late && !half.equals("am"))) h += 12;      // "во 8 навечер"
    else if (half.equals("am") && h == 12) h = 0;
    // "во 5" almost always means the afternoon; "во 5 наутро", and 5:30 in writing, do not
    else if (!written && h >= 1 && h <= 6 && !half.equals("am") && !early) h += 12;
    return h > 23 || m > 59 ? null : clock(h, m);
  }

  // ---- what the microphone hears comes in pieces
  /** two pieces, without repeating what they share: after a pause some services say the whole of it again (mergeText) */
  static String join(String a, String b) {
    a = a.trim(); b = b.trim();
    return a.isEmpty() || b.startsWith(a) ? b : b.isEmpty() || a.endsWith(b) ? a : a + " " + b;
  }
  private static final Pattern TWICE = Pattern.compile("(^|\\s)((?:\\S+\\s+){0,7}?\\S+)(?:\\s+\\2)+(?=\\s|$)", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
  /** a word, or a few, heard twice in a row is the service stuttering (despam) */
  static String once(String t) {
    t = t.replaceAll("\\s+", " ").trim();
    for (int i = 0; i < 5; i++) { String was = t; t = TWICE.matcher(t).replaceAll("$1$2"); if (t.equals(was)) break; }
    return t.trim();
  }
}
