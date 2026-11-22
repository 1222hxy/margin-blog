package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const logLimit = 512 << 10
const logPage = 48 << 10

type buildJob struct {
	mu      sync.Mutex
	data    []byte
	start   int64
	state   string
	result  *PreviewInfo
	failure string
}
type BuildStatus struct {
	State     string       `json:"state"`
	Output    string       `json:"output"`
	Offset    int64        `json:"offset"`
	Truncated bool         `json:"truncated"`
	More      bool         `json:"more"`
	Error     string       `json:"error,omitempty"`
	Result    *PreviewInfo `json:"result,omitempty"`
}

func (b *buildJob) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.data = append(b.data, p...)
	if extra := len(b.data) - logLimit; extra > 0 {
		for extra < len(b.data) && !utf8.RuneStart(b.data[extra]) {
			extra++
		}
		b.start += int64(extra)
		b.data = append([]byte(nil), b.data[extra:]...)
	}
	return len(p), nil
}
func (b *buildJob) status(after int64) BuildStatus {
	b.mu.Lock()
	defer b.mu.Unlock()
	total := b.start + int64(len(b.data))
	truncated := after < b.start || after > total
	if truncated {
		after = b.start
	}
	data := b.data[after-b.start:]
	// Avoid splitting UTF-8 around separate subprocess writes or pagination.
	var n int
	for n < len(data) && n < logPage {
		if b.state == "running" && !utf8.FullRune(data[n:]) {
			break
		}
		_, size := utf8.DecodeRune(data[n:])
		n += size
	}
	return BuildStatus{State: b.state, Output: strings.ToValidUTF8(string(data[:n]), "�"), Offset: after + int64(n), Truncated: truncated, More: n < len(data) && (b.state != "running" || n >= logPage), Result: b.result, Error: b.failure}
}

func (s *Studio) StartPreview(raw string) (string, error) {
	var req BuildRequest
	if len(raw) > 24<<20 || json.Unmarshal([]byte(raw), &req) != nil {
		return "", errors.New("无效的预览快照")
	}
	id, e := newID()
	if e != nil {
		return "", e
	}
	s.buildMu.Lock()
	if s.buildID != "" && s.builds[s.buildID].status(0).State == "running" {
		s.buildMu.Unlock()
		return "", errors.New("已有预览正在构建")
	}
	job := &buildJob{state: "running"}
	// Keep only this and the previous build logs in memory; previews are independent.
	for key := range s.builds {
		if key != s.buildID {
			delete(s.builds, key)
		}
	}
	s.builds[id] = job
	s.buildID = id
	s.buildMu.Unlock()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 12*time.Minute)
		defer cancel()
		info, err := s.buildPreview(ctx, req, id, job)
		job.mu.Lock()
		defer job.mu.Unlock()
		if err != nil {
			job.state = "failed"
			job.failure = err.Error()
		} else {
			job.state = "success"
			job.result = &info
		}
	}()
	return id, nil
}
func (s *Studio) PreviewStatus(id string, after int64) (BuildStatus, error) {
	s.buildMu.Lock()
	job, found := s.builds[id]
	s.buildMu.Unlock()
	if !found {
		return BuildStatus{}, errors.New("构建记录已失效")
	}
	return job.status(after), nil
}
func stage(log *buildJob, message string, args ...any) {
	fmt.Fprintf(log, "\n==> "+message+"\n", args...)
}
