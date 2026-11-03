package operations

import (
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
)

func TestFileTypesRegistered(t *testing.T) {
	for _, typ := range []string{"file.list", "file.stat", "file.read", "file.write", "file.mkdir", "file.rename", "file.delete", "file.chmod", "file.chown", "file.copy"} {
		if _, ok := Lookup(typ); !ok {
			t.Errorf("%s not registered", typ)
		}
	}
	if d, _ := Lookup("file.delete"); !d.Destructive {
		t.Error("file.delete must be destructive")
	}
	if d, _ := Lookup("file.write"); d.Destructive {
		t.Error("file.write should not require confirmation")
	}
}

func TestCleanFilePath(t *testing.T) {
	good := map[string]string{"/var/www": "/var/www", "/var//www/": "/var/www", "/srv/./a": "/srv/a", "/": "/"}
	for in, want := range good {
		got, err := CleanFilePath(in)
		if err != nil || got != want {
			t.Errorf("CleanFilePath(%q)=%q,%v want %q", in, got, err, want)
		}
	}
	bad := []string{"", "relative/path", "/var/../etc/shadow", "/a\x00b", "/a\nb", "/" + strings.Repeat("a", 256), "/" + strings.Repeat("a/", 2100)}
	for _, in := range bad {
		if _, err := CleanFilePath(in); err == nil {
			t.Errorf("CleanFilePath(%q) accepted", in)
		}
	}
}

func validate(t *testing.T, typ, params string) error {
	t.Helper()
	_, _, err := Validate(typ, json.RawMessage(params), 0)
	return err
}

func TestFileParamValidation(t *testing.T) {
	ok := []struct{ typ, p string }{
		{"file.list", `{"path":"/var/www"}`},
		{"file.stat", `{"path":"/"}`},
		{"file.read", `{"path":"/etc/hosts","length":1024}`},
		{"file.write", `{"path":"/srv/a.txt","content_base64":"aGk="}`},
		{"file.mkdir", `{"path":"/srv/new","parents":true}`},
		{"file.rename", `{"from":"/srv/a","to":"/srv/b"}`},
		{"file.delete", `{"path":"/srv/a","recursive":true}`},
	}
	for _, c := range ok {
		if err := validate(t, c.typ, c.p); err != nil {
			t.Errorf("%s %s rejected: %v", c.typ, c.p, err)
		}
	}
	big := base64.StdEncoding.EncodeToString(make([]byte, MaxFileWrite+1))
	bad := []struct{ typ, p string }{
		{"file.list", `{}`},
		{"file.list", `{"path":"/x","extra":1}`},
		{"file.read", `{"path":"/x","length":70000}`},
		{"file.read", `{"path":"/x","offset":-1}`},
		{"file.write", `{"path":"/","content_base64":""}`},
		{"file.write", `{"path":"/srv/a","content_base64":"!!"}`},
		{"file.write", `{"path":"/srv/a","content_base64":"` + big + `"}`},
		{"file.write", `{"path":"/srv/a","content_base64":"","if_match_sha256":"zz"}`},
		{"file.mkdir", `{"path":"/"}`},
		{"file.rename", `{"from":"/srv/a","to":"/srv/a"}`},
		{"file.rename", `{"from":"/srv/a","to":"/srv/a/b"}`},
		{"file.delete", `{"path":"/"}`},
		{"file.delete", `{"path":"/srv/../etc"}`},
	}
	for _, c := range bad {
		if err := validate(t, c.typ, c.p); err == nil {
			t.Errorf("%s %s accepted", c.typ, c.p)
		}
	}
}

func TestFileReadDefaultLength(t *testing.T) {
	req, _, err := Validate("file.read", json.RawMessage(`{"path":"/etc/hosts"}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	var p FileReadParams
	_ = json.Unmarshal(req.Params, &p)
	if p.Length != DefaultReadSize {
		t.Fatalf("default length %d", p.Length)
	}
}

func TestFileChmodChownCopyValidation(t *testing.T) {
	ok := map[string]string{
		"file.chmod": `{"path":"/srv/a","mode":"755"}`,
		"file.chown": `{"path":"/srv/a","owner":"www-data","group":"33"}`,
		"file.copy":  `{"from":"/srv/a","to":"/srv/b"}`,
	}
	for typ, p := range ok {
		if err := validate(t, typ, p); err != nil {
			t.Errorf("%s %s rejected: %v", typ, p, err)
		}
	}
	bad := map[string][]string{
		"file.chmod": {`{"path":"/srv/a","mode":"999"}`, `{"path":"/srv/a","mode":"u+x"}`, `{"path":"/srv/a","mode":"17777"}`, `{"path":"/","mode":"755"}`},
		"file.chown": {`{"path":"/srv/a"}`, `{"path":"/srv/a","owner":"root;rm"}`, `{"path":"/srv/a","group":"A B"}`},
		"file.copy":  {`{"from":"/srv/a","to":"/srv/a"}`, `{"from":"/srv/a","to":"/srv/a/b"}`, `{"from":"/srv/a","to":"/"}`, `{"from":"/","to":"/x"}`},
	}
	for typ, ps := range bad {
		for _, p := range ps {
			if err := validate(t, typ, p); err == nil {
				t.Errorf("%s %s accepted", typ, p)
			}
		}
	}
}

func TestParseFileModeNormalises(t *testing.T) {
	if v, err := ParseFileMode("0644"); err != nil || v != 0o644 {
		t.Fatalf("got %o %v", v, err)
	}
}
