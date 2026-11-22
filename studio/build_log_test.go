package main

import (
	"strings"
	"testing"
)

func TestBuildLogIncrementalUnicodeAndFailure(t *testing.T) {
	b := &buildJob{state: "running"}
	word := []byte("构建")
	_, _ = b.Write(word[:2])
	if next := b.status(0); next.Output != "" || next.Offset != 0 || next.More {
		t.Fatalf("partial rune: %#v", next)
	}
	_, _ = b.Write(word[2:])
	next := b.status(0)
	if next.Output != "构建" || next.Offset != int64(len(word)) {
		t.Fatalf("log: %#v", next)
	}
	_, _ = b.Write([]byte("\nfailed"))
	b.state = "failed"
	b.failure = "npm failed"
	next = b.status(next.Offset)
	if next.Output != "\nfailed" || next.State != "failed" || next.Error != "npm failed" {
		t.Fatalf("end: %#v", next)
	}
}

func TestBuildLogRetainsBoundedPagedTail(t *testing.T) {
	b := &buildJob{state: "success"}
	_, _ = b.Write([]byte(strings.Repeat("输", logLimit)))
	var offset int64
	var pages int
	for {
		status := b.status(offset)
		if status.Truncated != (pages == 0) || strings.Contains(status.Output, "�") {
			t.Fatalf("invalid page #%d", pages)
		}
		pages++
		offset = status.Offset
		if !status.More {
			break
		}
	}
	if pages < 2 || len(b.data) > logLimit || offset != int64(3*logLimit) {
		t.Fatalf("pages=%d offset=%d log bytes=%d", pages, offset, len(b.data))
	}
}

func TestPreviewOnlyDoesNotProduceReleaseFiles(t *testing.T) {
	s, e := newStudio(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	defer s.db.Close()
	req := BuildRequest{Base: strings.Repeat("a", 40), Title: "Existing", Target: "/posts/笔记/", PreviewOnly: true}
	files, e := s.blobs(req, "edition")
	if e != nil || len(files) != 0 {
		t.Fatalf("preview only files: %v (%v)", files, e)
	}
	req.Files = map[string]string{manifestPath: "{}"}
	if _, e = s.blobs(req, "edition"); e == nil {
		t.Fatal("accepted files for preview only")
	}
}
