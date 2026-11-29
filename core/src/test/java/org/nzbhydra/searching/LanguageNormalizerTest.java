package org.nzbhydra.searching;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class LanguageNormalizerTest {

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "English|English",
        "english|English",
        "  English  |English",
        "English (US)|English",
        "Spanish [Latin America]|Spanish",
        "en|English",
        "EN|English",
        "en-US|English",
        "en_GB|English",
        "eng|English",
        "de|German",
        "ger|German",
        "deu|German",
        "fr-FR|French",
        "fre|French",
        "zh-Hans-SG|Chinese",
        "zh-Hant-TW|Chinese",
        "Chinese-Hans-SG|Chinese",
        "Chinese-Mandarin|Chinese",
        "Brazilian Portuguese|Portuguese",
        "pt-BR|Portuguese",
        "Deutsch|German",
        "Français|French",
        "he|Hebrew",
        "iw|Hebrew",
        "ms-MY|Malay",
        "Malay (MY)|Malay",
        "no|Norwegian",
        "Norsk|Norwegian",
        "klingon|Klingon",
        "Dual Audio|Dual Audio",
        "nb|Norwegian",
        "nn|Norwegian",
        "Norwegian Bokmål|Norwegian",
        "Norwegian Nynorsk|Norwegian",
        "bn|Bengali",
        "Bangla|Bengali",
        "Bengali|Bengali",
        "fa|Persian",
        "Farsi|Persian",
        "fil|Filipino",
        "yue|Chinese",
        "my|Burmese",
        "Sinhalese|Sinhala",
        "Serbo-Croatian|Serbo-Croatian",
        "Swiss German|Swiss German",
        "Latin American Spanish|Spanish",
    })
    void shouldNormalize(String value, String expected) {
        assertThat(LanguageNormalizer.normalize(value)).isEqualTo(expected);
    }

    @Test
    void shouldReturnNullForBlank() {
        assertThat(LanguageNormalizer.normalize((String) null)).isNull();
        assertThat(LanguageNormalizer.normalize("  ")).isNull();
    }

    @Test
    void shouldNormalizeAndDeduplicateList() {
        final List<String> values = Arrays.asList("English (US)", "en-US", "de", null, "German", "klingon", "Klingon", "fr");

        assertThat(LanguageNormalizer.normalize(values)).containsExactly("English", "German", "Klingon", "French");
    }

    @Test
    void shouldMatchIndependentOfNotation() {
        assertThat(LanguageNormalizer.anyMatches(List.of("en-US", "fr"), List.of("english"))).isTrue();
        assertThat(LanguageNormalizer.anyMatches(List.of("Klingon"), List.of("klingon"))).isTrue();
        assertThat(LanguageNormalizer.anyMatches(List.of("de"), List.of("English", "French"))).isFalse();
        assertThat(LanguageNormalizer.anyMatches(List.of(), List.of("English"))).isFalse();
    }
}
