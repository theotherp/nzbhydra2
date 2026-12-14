package org.nzbhydra.downloading;

import com.google.common.io.BaseEncoding;
import jakarta.annotation.Nullable;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Finds the BitTorrent v1 infohash of a search result, as 40 lowercase hex characters. Torbox's cache check takes it
 * in this form.
 */
public final class Infohash {

    private static final Pattern HEX = Pattern.compile("^[0-9a-fA-F]{40}$");
    private static final Pattern BASE32 = Pattern.compile("^[A-Za-z2-7]{32}$");
    private static final Pattern MAGNET_BTIH = Pattern.compile("[?&]xt=urn:btih:([^&]+)", Pattern.CASE_INSENSITIVE);

    private Infohash() {
    }

    /**
     * Prefers the torznab "infohash" attribute and falls back to the btih of a magnet link.
     */
    @Nullable
    public static String fromAttributesOrLink(Map<String, String> attributes, @Nullable String link) {
        String fromAttribute = normalize(attributes.get("infohash"));
        if (fromAttribute != null) {
            return fromAttribute;
        }
        if (link == null || !link.regionMatches(true, 0, "magnet:", 0, 7)) {
            return null;
        }
        Matcher matcher = MAGNET_BTIH.matcher(link);
        if (!matcher.find()) {
            return null;
        }
        return normalize(URLDecoder.decode(matcher.group(1), StandardCharsets.UTF_8));
    }

    /**
     * Returns the hash as lowercase hex. Magnet links may carry the hash base32 encoded. Anything else is not an
     * infohash and returns null.
     */
    @Nullable
    public static String normalize(@Nullable String hash) {
        if (hash == null) {
            return null;
        }
        String trimmed = hash.trim();
        if (HEX.matcher(trimmed).matches()) {
            return trimmed.toLowerCase(Locale.ROOT);
        }
        if (BASE32.matcher(trimmed).matches()) {
            return BaseEncoding.base16().lowerCase().encode(BaseEncoding.base32().decode(trimmed.toUpperCase(Locale.ROOT)));
        }
        return null;
    }
}
