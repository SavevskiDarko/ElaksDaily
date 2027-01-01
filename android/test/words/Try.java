package mk.centrala.widget;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;

/** For words.mjs: a sentence on each line, with when it is said and what is chosen by hand; what Words makes of it comes back. */
final class Try {
  private static String or(Object o) { return o == null ? "-" : String.valueOf(o); }
  private static String marks(String text, List<int[]> l) {
    StringBuilder b = new StringBuilder();
    l.stream().sorted((x, y) -> x[0] - y[0]).forEach((r) -> b.append(b.length() > 0 ? "|" : "").append(text, r[0], r[1]));
    return b.toString();
  }
  public static void main(String[] a) throws Exception {
    BufferedReader in = new BufferedReader(new InputStreamReader(System.in, "UTF-8"));
    PrintStream out = new PrintStream(System.out, false, "UTF-8");
    for (String line; (line = in.readLine()) != null; ) {
      if (line.isEmpty()) continue;
      if (line.startsWith("twice\t")) { out.println(Words.once(line.substring(6))); continue; }
      String[] p = line.split("\t", -1);         // now, heard, areas, by hand: day, time, area, star; the sentence, with ¶ for a new line in it
      Words.Hand h = new Words.Hand();
      if (!p[3].isEmpty()) h.day = LocalDate.parse(p[3]);
      if (!p[4].isEmpty()) h.time = p[4].equals("none") ? "" : p[4];
      if (!p[5].isEmpty()) h.area = p[5];
      if (!p[6].isEmpty()) h.star = p[6].equals("1");
      String text = p[7].replace('¶', '\n');
      Words w = new Words(text, LocalDateTime.parse(p[0]), p[1].equals("1"), h, p[2].isEmpty() ? null : Arrays.asList(p[2].split(",")));
      out.println(String.join("\t", w.title, or(w.day), or(w.time), or(w.area), w.star ? "1" : "0", marks(text, w.used), marks(text, w.over)).replace('\n', '¶'));
    }
    out.flush();
  }
}
