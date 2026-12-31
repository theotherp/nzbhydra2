package org.nzbhydra.webaccess;

import java.time.Duration;
import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;

/**
 * Parses the Retry-After header which is either a number of seconds or an HTTP date.
 */
public final class RetryAfter {

    /**
     * Also used for 0 or a date in the past so that the server isn't called again immediately.
     */
    private static final Duration MIN = Duration.ofSeconds(1);
    private static final Duration MAX = Duration.ofHours(24);

    private RetryAfter() {
    }

    /**
     * @return The time to wait, between one second and 24 hours, or null if the header is missing or invalid
     */
    public static Duration parse(String header, Instant now) {
        if (header == null || header.isBlank()) {
            return null;
        }
        final String value = header.trim();
        if (value.chars().allMatch(x -> x >= '0' && x <= '9')) {
            //More digits than this exceed the maximum anyway and might not fit into a long
            return value.length() > 9 ? MAX : clamp(Duration.ofSeconds(Long.parseLong(value)));
        }
        try {
            return clamp(Duration.between(now, ZonedDateTime.parse(value, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant()));
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    private static Duration clamp(Duration duration) {
        if (duration.compareTo(MIN) < 0) {
            return MIN;
        }
        return duration.compareTo(MAX) > 0 ? MAX : duration;
    }

}
