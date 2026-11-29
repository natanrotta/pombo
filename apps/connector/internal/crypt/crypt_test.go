package crypt

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"testing"
)

type vector struct {
	Key, DeviceID, Plaintext, Sealed string
}

func loadVector(t *testing.T) vector {
	t.Helper()
	raw, err := os.ReadFile("testdata/vector.json")
	if err != nil {
		t.Fatal(err)
	}
	var v vector
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	return v
}

func TestOpensTheValueSealedByNode(t *testing.T) {
	v := loadVector(t)
	box, err := New(v.Key)
	if err != nil {
		t.Fatal(err)
	}
	got, err := box.Open(v.DeviceID, v.Sealed)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != v.Plaintext {
		t.Fatalf("got %q, want %q", got, v.Plaintext)
	}
}

func TestRoundTripIsBoundToTheDevice(t *testing.T) {
	v := loadVector(t)
	box, _ := New(v.Key)
	sealed, err := box.Seal("device-a", []byte("hello"))
	if err != nil {
		t.Fatal(err)
	}
	if got, err := box.Open("device-a", sealed); err != nil || string(got) != "hello" {
		t.Fatalf("round trip: %q, %v", got, err)
	}
	if _, err := box.Open("device-b", sealed); err == nil {
		t.Fatal("a value sealed for one device opened for another")
	}
}

func TestRejectsMalformedValuesAndKeys(t *testing.T) {
	v := loadVector(t)
	box, _ := New(v.Key)
	for _, value := range []string{"", "hello", "v1.", "v1.!!", "v1.AAAA", "v2." + v.Sealed[3:]} {
		if _, err := box.Open(v.DeviceID, value); err == nil {
			t.Errorf("opened %q", value)
		}
	}
	for _, key := range []string{"", "not base64!", base64.StdEncoding.EncodeToString([]byte("short"))} {
		if _, err := New(key); err == nil {
			t.Errorf("accepted key %q", key)
		}
	}
}
