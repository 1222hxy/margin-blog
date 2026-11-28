package main

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

//go:embed frontend/src/cover-templates.json
var coverTemplatesJSON []byte
var coverTemplates = func() []string {
	var out []string
	if err := json.Unmarshal(coverTemplatesJSON, &out); err != nil {
		panic(err)
	}
	return out
}()

type LegacyCoverOptions struct {
	Palette  int   `json:"palette"`
	Seed     int64 `json:"seed"`
	Flow     int   `json:"flow"`
	Softness int   `json:"softness"`
	Grain    int   `json:"grain"`
}

var ellipsePattern = regexp.MustCompile(`<ellipse[^>]+/>`)
var ellipseNumber = regexp.MustCompile(`(cx|cy|rx|ry)="(-?\d+)"`)
var ribbonPath = regexp.MustCompile(`<path d="([^"]+)"`)
var pathNumber = regexp.MustCompile(`-?\d+`)
var noiseSeed = regexp.MustCompile(`seed="\d+"`)
var blurPattern = regexp.MustCompile(`stdDeviation="(\d+)"`)
var generatorMarker = regexp.MustCompile(`<desc>studio-gradient-v1:(\d+):(\d+):(\d+):(\d+):(\d+)</desc>`)

func coverNumber(s string) int { n, _ := strconv.Atoi(s); return n }

func generateLegacyCover(o LegacyCoverOptions) (string, error) {
	if o.Palette < 0 || o.Palette >= len(coverTemplates) || o.Seed < 0 || o.Seed > 2147483647 || o.Flow < 0 || o.Flow > 100 || o.Softness < 0 || o.Softness > 100 || o.Grain < 0 || o.Grain > 100 {
		return "", errors.New("封面参数无效")
	}
	state := uint32(o.Seed)
	strength := o.Flow
	if o.Seed == 0 {
		strength -= 50
	}
	offset := func(span int) int {
		state = state*1664525 + 1013904223
		return (int(state%uint32(span*2+1)) - span) * strength / 100
	}
	svg := coverTemplates[o.Palette]
	if o.Seed != 0 || o.Flow != 50 {
		svg = ellipsePattern.ReplaceAllStringFunc(svg, func(ellipse string) string {
			return ellipseNumber.ReplaceAllStringFunc(ellipse, func(attr string) string {
				m := ellipseNumber.FindStringSubmatch(attr)
				return fmt.Sprintf(`%s="%d"`, m[1], coverNumber(m[2])+offset(100))
			})
		})
		svg = ribbonPath.ReplaceAllStringFunc(svg, func(path string) string {
			m := ribbonPath.FindStringSubmatch(path)
			dx, dy, tilt := offset(140), offset(140), offset(35)
			index, x := 0, 0
			shape := pathNumber.ReplaceAllStringFunc(m[1], func(value string) string {
				n := coverNumber(value)
				index++
				if index%2 == 1 {
					x = n
					return strconv.Itoa(n + dx)
				}
				return strconv.Itoa(n + dy + x*tilt/100)
			})
			return `<path d="` + shape + `"`
		})
		svg = noiseSeed.ReplaceAllString(svg, fmt.Sprintf(`seed="%d"`, o.Seed%10000))
	}
	svg = blurPattern.ReplaceAllStringFunc(svg, func(value string) string {
		n := coverNumber(blurPattern.FindStringSubmatch(value)[1]) + (o.Softness-50)/3
		return fmt.Sprintf(`stdDeviation="%d"`, max(2, n))
	})
	svg = strings.Replace(svg, `opacity=".19" style=`, fmt.Sprintf(`opacity="%.2f" style=`, float64(o.Grain)/100), 1)
	marker := fmt.Sprintf("studio-gradient-v1:%d:%d:%d:%d:%d", o.Palette, o.Seed, o.Flow, o.Softness, o.Grain)
	return strings.Replace(svg, "  <defs>", "  <desc>"+marker+"</desc>\n  <defs>", 1), nil
}
func isGeneratedCover(data []byte) bool {
	if len(data) > 32<<10 {
		return false
	}
	if m := generatorSeedMarker.FindSubmatch(data); len(m) == 3 {
		seed, err := strconv.ParseInt(string(m[2]), 10, 64)
		if err != nil {
			return false
		}
		svg, err := generateCover(CoverOptions{Seed: seed, Version: coverNumber(string(m[1]))})
		return err == nil && bytes.Equal([]byte(svg), data)
	}
	m := generatorMarker.FindSubmatch(data)
	if len(m) != 6 {
		return false
	}
	o := LegacyCoverOptions{Palette: coverNumber(string(m[1])), Seed: int64(coverNumber(string(m[2]))), Flow: coverNumber(string(m[3])), Softness: coverNumber(string(m[4])), Grain: coverNumber(string(m[5]))}
	svg, err := generateLegacyCover(o)
	return err == nil && bytes.Equal([]byte(svg), data)
}
func (s *Studio) StoreGeneratedCover(o CoverOptions) (string, error) {
	svg, err := generateCover(o)
	if err != nil {
		return "", err
	}
	return s.storeImageAsset([]byte(svg), "svg")
}

type CoverOptions struct {
	Version int   `json:"version,omitempty"`
	Seed    int64 `json:"seed"`
}

var generatorSeedMarker = regexp.MustCompile(`<desc>studio-gradient-v([23]):(\d+)</desc>`)
var coverColorPattern = regexp.MustCompile(`(?i)#[0-9a-f]{6}`)
var coverAxisPattern = regexp.MustCompile(`(<linearGradient id="base" )x1="[^"]+" y1="[^"]+" x2="[^"]+" y2="[^"]+"`)
var coverTitlePattern = regexp.MustCompile(`<title id="title">[^<]+</title>`)

func generateCover(o CoverOptions) (string, error) {
	if o.Version == 0 || o.Version == 3 {
		return renderCoverV3(o.Seed)
	}
	if o.Version != 2 {
		return "", errors.New("不支持的封面版本")
	}
	if o.Seed < 0 || o.Seed > 2147483647 {
		return "", errors.New("种子必须是 0 到 2147483647 的整数")
	}
	state := uint32(o.Seed)
	next := func(limit int) int {
		state += 0x9e3779b9
		x := state
		x = (x ^ (x >> 16)) * 0x21f0aaad
		x = (x ^ (x >> 15)) * 0x735a2d97
		return int((x ^ (x >> 15)) % uint32(limit))
	}
	options := LegacyCoverOptions{Palette: next(len(coverTemplates)), Seed: int64(1 + next(2147483647)), Flow: 45 + next(46), Softness: 40 + next(41), Grain: 8 + next(13)}
	svg, err := generateLegacyCover(options)
	if err != nil {
		return "", err
	}
	hue, spread, saturation := next(360), 25+next(101), 50+next(25)
	colors := map[string]string{}
	svg = coverColorPattern.ReplaceAllStringFunc(svg, func(hex string) string {
		if saved, ok := colors[hex]; ok {
			return saved
		}
		r, _ := strconv.ParseInt(hex[1:3], 16, 32)
		g, _ := strconv.ParseInt(hex[3:5], 16, 32)
		b, _ := strconv.ParseInt(hex[5:7], 16, 32)
		light := max(40, min(85, int((max(r, g, b)+min(r, g, b))*100/510)+next(9)-4))
		color := fmt.Sprintf("hsl(%d,%d%%,%d%%)", (hue+next(spread*2+1)-spread+360)%360, saturation+next(11), light)
		colors[hex] = color
		return color
	})
	svg = coverAxisPattern.ReplaceAllStringFunc(svg, func(value string) string {
		return fmt.Sprintf(`%sx1="%d" y1="%d" x2="%d" y2="%d"`, coverAxisPattern.FindStringSubmatch(value)[1], next(513), next(513), next(513), next(513))
	})
	svg = coverTitlePattern.ReplaceAllString(svg, fmt.Sprintf(`<title id="title">Gradient %d</title>`, o.Seed))
	return generatorMarker.ReplaceAllString(svg, fmt.Sprintf(`<desc>studio-gradient-v2:%d</desc>`, o.Seed)), nil
}
