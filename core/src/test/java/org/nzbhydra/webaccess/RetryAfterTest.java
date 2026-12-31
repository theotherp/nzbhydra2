package org.nzbhydra.webaccess;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

public class RetryAfterTest {

    private static final Instant NOW = Instant.parse("2026-12-31T10:00:00Z");

    @Test
    void shouldParseSeconds() {
        assertThat(RetryAfter.parse("120", NOW)).isEqualTo(Duration.ofSeconds(120));
        assertThat(RetryAfter.parse(" 7 ", NOW)).isEqualTo(Duration.ofSeconds(7));
    }

    @Test
    void shouldParseHttpDate() {
        assertThat(RetryAfter.parse("Thu, 31 Dec 2026 10:05:00 GMT", NOW)).isEqualTo(Duration.ofMinutes(5));
    }

    @Test
    void shouldWaitAtLeastOneSecond() {
        assertThat(RetryAfter.parse("0", NOW)).isEqualTo(Duration.ofSeconds(1));
        assertThat(RetryAfter.parse("Thu, 31 Dec 2026 09:00:00 GMT", NOW)).isEqualTo(Duration.ofSeconds(1));
    }

    @Test
    void shouldWaitAtMostOneDay() {
        assertThat(RetryAfter.parse("999999", NOW)).isEqualTo(Duration.ofHours(24));
        assertThat(RetryAfter.parse("99999999999999999999999", NOW)).isEqualTo(Duration.ofHours(24));
        assertThat(RetryAfter.parse("Sat, 02 Jan 2027 10:00:00 GMT", NOW)).isEqualTo(Duration.ofHours(24));
    }

    @Test
    void shouldIgnoreMissingOrInvalidValues() {
        assertThat(RetryAfter.parse(null, NOW)).isNull();
        assertThat(RetryAfter.parse(" ", NOW)).isNull();
        assertThat(RetryAfter.parse("-5", NOW)).isNull();
        assertThat(RetryAfter.parse("soon", NOW)).isNull();
    }
}
