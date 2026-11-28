package main

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strconv"
)

//go:embed frontend/src/cover-v3.json
var coverV3JSON []byte
var coverV3Recipe = func() (r struct {
	Palettes [][2]string
	Params   map[string][2]int
	SVG      string
}) {
	if err := json.Unmarshal(coverV3JSON, &r); err != nil {
		panic(err)
	}
	return
}()
var coverToken = regexp.MustCompile(`\{(\w+)\}`)

func renderCoverV3(seed int64) (string, error) {
	if seed < 0 || seed > 2147483647 {
		return "", errors.New("种子必须是 0 到 2147483647 的整数")
	}
	state := uint32(seed)
	next := func(n int) int {
		state += 0x9e3779b9
		x := (state ^ (state >> 16)) * 0x21f0aaad
		x = (x ^ (x >> 15)) * 0x735a2d97
		return int((x ^ (x >> 15)) % uint32(n))
	}
	r := coverV3Recipe
	primary, accent := r.Palettes[next(len(r.Palettes))], r.Palettes[next(len(r.Palettes))]
	names := make([]string, 0, len(r.Params))
	for k := range r.Params {
		names = append(names, k)
	}
	sort.Strings(names)
	p := map[string]int{}
	for _, k := range names {
		v := r.Params[k]
		p[k] = v[0] + next(v[1]-v[0]+1)
	}
	blend := func(a, b string, w int) string {
		var rgb [3]int
		for j, i := range []int{1, 3, 5} {
			x, _ := strconv.ParseInt(a[i:i+2], 16, 16)
			y, _ := strconv.ParseInt(b[i:i+2], 16, 16)
			rgb[j] = (int(x)*(100-w) + int(y)*w + 50) / 100
		}
		return fmt.Sprintf("#%02x%02x%02x", rgb[0], rgb[1], rgb[2])
	}
	a, b := blend(primary[0], accent[0], p["w"]), blend(primary[1], accent[1], p["w"])
	p["seed"] = int(seed)
	p["c1"] = p["cy"] + p["arch"]
	p["c2"] = p["cy"] + p["swing"]
	p["end"] = p["cy"] + p["rise"]
	p["angle"] = p["turn"] + 180*p["flip"]
	p["b2"] = p["c2"] + p["tip"]
	p["b1"] = p["c1"] + p["mouth"]
	p["startB"] = p["cy"] + p["mouth"] + p["lift"]
	p["bank0"] = p["cy"] + p["shelf"]
	p["bank1"] = p["c1"] + p["mouth"] + p["shelf"]
	p["bank2"] = p["c2"] + 2*p["shelf"]
	p["bank3"] = p["end"] + 3*p["shelf"]
	values := map[string]string{"a": a, "b": b, "mid": blend(a, b, p["mix"]), "deep": blend(a, "#272643", p["shade"]), "pale": blend(a, "#f6ebec", p["tint"]), "shine": blend(b, "#fff3df", p["tint"])}
	for k, v := range p {
		values[k] = strconv.Itoa(v)
	}
	return coverToken.ReplaceAllStringFunc(r.SVG, func(tok string) string { return values[tok[1:len(tok)-1]] }), nil
}
