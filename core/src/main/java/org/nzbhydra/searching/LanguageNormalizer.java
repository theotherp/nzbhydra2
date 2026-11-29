package org.nzbhydra.searching;

import com.google.common.base.Strings;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Maps the language values indexers send in their "language" and "subs" attributes to one English language name.
 * Indexers are inconsistent: the same language arrives as "English", "english", "English (US)", "en", "en-US" or
 * "eng" (#1131). Values that cannot be recognized are returned trimmed with their first letter capitalized, so they
 * still compare case-insensitively.
 * <p>
 * Only the English display names from {@link Locale} are used because the native image does not carry the locale
 * data needed for other display languages. A few native names that indexers use are listed by hand instead. Where
 * the JDK's name for a language differs from the common one or has changed between JDK versions ("Bangla"), the name
 * is pinned so that configured languages keep matching after a JDK upgrade.
 */
public final class LanguageNormalizer {

    private static final Logger logger = LoggerFactory.getLogger(LanguageNormalizer.class);

    private static final Pattern LANGUAGE_TAG = Pattern.compile("^[A-Za-z]{2,3}([-_][A-Za-z0-9]{1,8})*$");
    private static final Pattern TRAILING_QUALIFIER = Pattern.compile("\\s*[(\\[].*$");
    private static final Pattern TOKEN_SEPARATOR = Pattern.compile("[\\s_-]+");

    private static final Map<String, String> BY_NAME = new HashMap<>();
    private static final Map<String, String> BY_CODE = new HashMap<>();

    static {
        for (String code : Locale.getISOLanguages()) {
            final Locale locale = Locale.forLanguageTag(code);
            final String name = locale.getDisplayLanguage(Locale.ENGLISH);
            if (Strings.isNullOrEmpty(name) || name.equalsIgnoreCase(code)) {
                continue;
            }
            BY_CODE.put(code, name);
            try {
                BY_CODE.put(locale.getISO3Language(), name);
            } catch (Exception ignored) {
                //No three letter code known
            }
            BY_NAME.put(name.toLowerCase(Locale.ROOT), name);
        }
        //ISO 639-2/B codes, which Locale only knows in their terminology form
        addBibliographicCode("alb", "sq");
        addBibliographicCode("arm", "hy");
        addBibliographicCode("baq", "eu");
        addBibliographicCode("bur", "my");
        addBibliographicCode("chi", "zh");
        addBibliographicCode("cze", "cs");
        addBibliographicCode("dut", "nl");
        addBibliographicCode("fre", "fr");
        addBibliographicCode("geo", "ka");
        addBibliographicCode("ger", "de");
        addBibliographicCode("gre", "el");
        addBibliographicCode("ice", "is");
        addBibliographicCode("mac", "mk");
        addBibliographicCode("may", "ms");
        addBibliographicCode("per", "fa");
        addBibliographicCode("rum", "ro");
        addBibliographicCode("slo", "sk");
        addBibliographicCode("wel", "cy");
        //Codes still in use but deprecated
        addBibliographicCode("iw", "he");
        addBibliographicCode("in", "id");
        addBibliographicCode("ji", "yi");

        if (BY_CODE.isEmpty()) {
            logger.warn("No language names available from the JDK. Language codes like \"en\" will not be recognized");
        }

        pin("Bengali", List.of("bn", "ben"), "bangla");
        pin("Burmese", List.of("my", "mya", "bur"), "myanmar");
        pin("Chinese", List.of("zh", "zho", "chi", "yue"), "mandarin", "cantonese", "中文", "simplified chinese", "traditional chinese");
        pin("Filipino", List.of("fil", "tl", "tgl"), "tagalog");
        pin("Norwegian", List.of("no", "nor", "nb", "nob", "nn", "nno"), "norsk", "norwegian bokmål", "norwegian bokmal", "bokmål", "bokmal",
            "norwegian nynorsk", "nynorsk");
        pin("Persian", List.of("fa", "fas", "per"), "farsi");
        pin("Sinhala", List.of("si", "sin"), "sinhalese");
        addNames("Danish", "dansk");
        addNames("Dutch", "nederlands", "flemish", "vlaams");
        addNames("Finnish", "suomi");
        addNames("French", "français", "francais");
        addNames("German", "deutsch");
        addNames("Hungarian", "magyar");
        addNames("Italian", "italiano");
        addNames("Japanese", "日本語");
        addNames("Korean", "한국어");
        addNames("Polish", "polski");
        addNames("Portuguese", "português", "portugues", "brazilian", "brazilian portuguese", "european portuguese");
        addNames("Russian", "русский");
        addNames("Spanish", "español", "espanol", "castellano", "castilian", "latino", "latin american spanish");
        addNames("Swedish", "svenska");
        addNames("Turkish", "türkçe", "turkce");
    }

    private LanguageNormalizer() {
    }

    private static void addBibliographicCode(String code, String knownCode) {
        final String name = BY_CODE.get(knownCode);
        if (name != null) {
            BY_CODE.put(code, name);
        }
    }

    /**
     * Makes {@code name} the result for the codes, the aliases and whatever name the JDK uses for the codes.
     */
    private static void pin(String name, List<String> codes, String... aliases) {
        for (String code : codes) {
            final String jdkName = BY_CODE.get(code);
            if (jdkName != null) {
                BY_NAME.put(jdkName.toLowerCase(Locale.ROOT), name);
            }
            BY_CODE.put(code, name);
        }
        BY_NAME.put(name.toLowerCase(Locale.ROOT), name);
        addNames(name, aliases);
    }

    private static void addNames(String name, String... aliases) {
        for (String alias : aliases) {
            BY_NAME.put(alias.toLowerCase(Locale.ROOT), name);
        }
    }

    /**
     * @return the English name of the language, the trimmed value with its first letter capitalized if the language
     * is unknown, or null for a blank value
     */
    public static String normalize(String value) {
        if (value == null) {
            return null;
        }
        final String trimmed = value.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        //"English (US)", "Spanish [Latin America]"
        String base = TRAILING_QUALIFIER.matcher(trimmed).replaceAll("").trim();
        if (base.isEmpty()) {
            base = trimmed;
        }
        final String lowerCase = base.toLowerCase(Locale.ROOT);
        final String byName = BY_NAME.get(lowerCase);
        if (byName != null) {
            return byName;
        }
        if (LANGUAGE_TAG.matcher(base).matches()) {
            final String primary = TOKEN_SEPARATOR.split(lowerCase)[0];
            final String byCode = BY_CODE.get(primary);
            if (byCode != null) {
                return byCode;
            }
        }
        //"Chinese-Hans-SG", "Chinese-Mandarin". Only the first word counts: "Serbo-Croatian" is not Croatian
        final String[] tokens = TOKEN_SEPARATOR.split(lowerCase);
        if (tokens.length > 1) {
            final String first = BY_NAME.get(tokens[0]);
            if (first != null) {
                return first;
            }
        }
        return Character.toUpperCase(base.charAt(0)) + base.substring(1);
    }

    /**
     * @return the normalized values without blanks and duplicates, in the order they were first found
     */
    public static List<String> normalize(Collection<String> values) {
        if (values == null || values.isEmpty()) {
            return new ArrayList<>();
        }
        final Set<String> seenLowerCase = new LinkedHashSet<>();
        final List<String> normalized = new ArrayList<>();
        for (String value : values) {
            final String language = normalize(value);
            if (language != null && seenLowerCase.add(language.toLowerCase(Locale.ROOT))) {
                normalized.add(language);
            }
        }
        return normalized;
    }

    /**
     * @return true if any of the values is the same language as any of the wanted ones
     */
    public static boolean anyMatches(Collection<String> values, Collection<String> wanted) {
        final Set<String> wantedLowerCase = new LinkedHashSet<>();
        for (String language : normalize(wanted)) {
            wantedLowerCase.add(language.toLowerCase(Locale.ROOT));
        }
        return normalize(values).stream().anyMatch(x -> wantedLowerCase.contains(x.toLowerCase(Locale.ROOT)));
    }

}
