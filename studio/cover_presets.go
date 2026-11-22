package main

import (
	"bytes"
	"embed"
	"errors"
	"regexp"
)

// These are static, project-owned artwork, not SVG supplied by a draft or upload.
//
//go:embed frontend/src/cover-presets/*.svg
var coverFiles embed.FS

const coverDir = "frontend/src/cover-presets"

var coverIDPattern = regexp.MustCompile(`^[0-9]{2}-[a-z]+(?:-[a-z]+)*$`)

// Keep previously shipped artwork in the bundle if new versions are added,
// so older published drafts can still be restored by their content hash.
var trustedCoverAssets = func() map[string][]byte {
	entries, err := coverFiles.ReadDir(coverDir)
	if err != nil {
		panic(err)
	}
	trusted := make(map[string][]byte, len(entries))
	for _, entry := range entries {
		data, err := coverFiles.ReadFile(coverDir + "/" + entry.Name())
		if err != nil {
			panic(err)
		}
		trusted[imageAssetKey(data, "svg")] = data
	}
	return trusted
}()

func isTrustedCoverAsset(key string, data []byte) bool {
	trusted, ok := trustedCoverAssets[key]
	return (ok && bytes.Equal(trusted, data)) || (imageAssetKey(data, "svg") == key && isGeneratedCover(data))
}

func (s *Studio) StoreCoverPreset(id string) (string, error) {
	if !coverIDPattern.MatchString(id) {
		return "", errors.New("未知的渐变封面预设")
	}
	data, err := coverFiles.ReadFile(coverDir + "/" + id + ".svg")
	if err != nil {
		return "", errors.New("未知的渐变封面预设")
	}
	return s.storeImageAsset(data, "svg")
}
