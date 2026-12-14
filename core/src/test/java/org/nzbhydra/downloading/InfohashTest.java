package org.nzbhydra.downloading;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class InfohashTest {

    private static final String HEX = "0123456789abcdef0123456789abcdef01234567";

    @Test
    void shouldPreferInfohashAttribute() {
        String hash = Infohash.fromAttributesOrLink(Map.of("infohash", HEX.toUpperCase()), "magnet:?xt=urn:btih:ffffffffffffffffffffffffffffffffffffffff");

        assertThat(hash).isEqualTo(HEX);
    }

    @Test
    void shouldReadHexHashFromMagnetLink() {
        String hash = Infohash.fromAttributesOrLink(Map.of(), "magnet:?dn=Some+Title&xt=urn:btih:" + HEX + "&tr=udp://tracker");

        assertThat(hash).isEqualTo(HEX);
    }

    @Test
    void shouldConvertBase32HashFromMagnetLink() {
        //Base32 of the bytes 0x01 0x23 ... 0x67
        String hash = Infohash.fromAttributesOrLink(Map.of(), "magnet:?xt=urn:btih:AERUKZ4JVPG66AJDIVTYTK6N54ASGRLH");

        assertThat(hash).isEqualTo(HEX);
    }

    @Test
    void shouldReturnNullWithoutHash() {
        assertThat(Infohash.fromAttributesOrLink(Map.of(), "https://indexer/download/123.torrent")).isNull();
        assertThat(Infohash.fromAttributesOrLink(Map.of(), null)).isNull();
        assertThat(Infohash.fromAttributesOrLink(Map.of("infohash", "not-a-hash"), "magnet:?dn=no+hash")).isNull();
    }
}
