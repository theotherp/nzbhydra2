package org.nzbhydra.mockserver;

import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

@RestController
public class MockTorbox {

    private static final AtomicReference<Map<String, String>> LAST_TORRENT_REQUEST = new AtomicReference<>();

    @PostMapping(value = "/torbox/v1/api/torrents/createtorrent", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String, Object> createTorrent(@RequestParam(value = "file", required = false) MultipartFile file,
                                             @RequestParam(value = "magnet", required = false) String magnet,
                                             @RequestParam(value = "name", required = false) String name) throws IOException {
        Map<String, String> request = new LinkedHashMap<>();
        request.put("name", name);
        request.put("magnet", magnet);
        request.put("file", file == null ? null : new String(file.getBytes(), StandardCharsets.UTF_8));
        LAST_TORRENT_REQUEST.set(request);
        //Shaped like the real answer to a torrent add: a hash and a torrent ID. Core reads the hash as the download ID and
        //rejects a success without either, so answering with a usenetdownload_id here fails the torrent system test.
        return Map.of("success", true, "error", "", "detail", "Torrent Added Successfully",
            "data", Map.of("hash", "mock-torrent-hash-123", "torrent_id", 123, "auth_id", "mock-auth"));
    }

    //Core assigns the category as a Torbox tag by editing the torrent after adding it
    @PutMapping(value = "/torbox/v1/api/torrents/edittorrent", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Map<String, Object> editTorrent(@RequestBody Map<String, Object> body) {
        LAST_TORRENT_REQUEST.updateAndGet(previous -> {
            Map<String, String> request = previous == null ? new LinkedHashMap<>() : new LinkedHashMap<>(previous);
            Object tags = body.get("tags");
            request.put("tags", tags instanceof List<?> list ? String.join(",", list.stream().map(String::valueOf).toList()) : null);
            request.put("editedTorrentId", String.valueOf(body.get("torrent_id")));
            return request;
        });
        return Map.of("success", true, "error", "", "detail", "Torrent edited successfully");
    }

    //Reports every hash starting with 0-7 as cached, so roughly half of the mock torrent results show as cached
    @GetMapping("/torbox/v1/api/torrents/checkcached")
    public Map<String, Object> checkCached(@RequestParam(value = "hash", required = false) List<String> hashes) {
        List<Map<String, Object>> cached = (hashes == null ? List.<String>of() : hashes).stream()
            .flatMap(hash -> Arrays.stream(hash.split(",")))
            .filter(hash -> !hash.isEmpty() && hash.charAt(0) >= '0' && hash.charAt(0) <= '7')
            .map(hash -> Map.<String, Object>of("name", "Cached " + hash, "size", 1000, "hash", hash))
            .toList();
        return Map.of("success", true, "error", "", "detail", "Torrent cache status retrieved successfully.", "data", cached);
    }

    @GetMapping("/torbox/recording")
    public Map<String, String> recording() {
        Map<String, String> request = LAST_TORRENT_REQUEST.get();
        return request == null ? Map.of() : request;
    }
}
