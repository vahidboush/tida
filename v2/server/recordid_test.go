package main

import (
	"encoding/json"
	"testing"
)

// recordIDFast must agree with the full recordIDOf on every input:
// either it returns the same id, or it returns ("", false) and the
// caller falls back to the full path. This test pins that contract.
func TestRecordIDFastAgreement(t *testing.T) {
	cases := []string{
		`{"id":"U-1","name":"x"}`,
		`{"name":"x","id":"U-2"}`,
		`{"id":"  U-3  ","name":"x"}`,
		`{"code":"KB-1","title":"t"}`,
		`{"id":"","code":"KB-2"}`,
		`{"id":123,"code":"KB-3"}`,
		`{"id":null,"code":"KB-4"}`,
		`{"id":"U-5","nested":{"id":"NESTED"}}`,
		`{"nested":{"id":"NESTED"},"id":"U-6"}`,
		`{"arr":[{"id":"A1"}],"id":"U-7"}`,
		`{"id":"U-8","arr":[{"id":"A1"},{"id":"A2"}]}`,
		`{"key":"K-1","v":1}`,
		`{"num":42}`,
		`{"ts":"2026-01-01","username":"ali"}`,
		`"plain string"`,
		`{"id":"a\"b"}`,
		`{"id":"a\\b"}`,
		`{"id":"a/b"}`,
		`{"id":"\u0041BC"}`,
		`{"\u0069d":"U-9"}`,
		`{"id":"\ud83d\ude00"}`,
		`{"id":"U-10","id":"U-11"}`,
		`{"code":"C-1","id":"U-12"}`,
		`{"id" : "U-13" }`,
		"{\n  \"id\" : \"U-14\",\n  \"x\" : [1, 2, {\"y\": true}]\n}",
		`{"id":"U-15"} trailing`,
		`{"id":"U-16"`,
		`not json`,
		`{"id":"U-17","broken":}`,
		`[1,2,3]`,
		`123`,
		`{"id":""}`,
		`{"id":"   "}`,
		`{"id":"x\ty"}`,
		`{"id":"caf\u00e9"}`,
		`{"id":"a\uD83D\uDE00b"}`,
		`{"id":"\uD800"}`,
		`{"id":"\uD800\u0041"}`,
		`{"id":"\uDC00"}`,
		`{"ID":"UPPER"}`,
		`{"Id":"Mixed"}`,
	}
	for _, c := range cases {
		raw := json.RawMessage(c)
		full := recordIDOf(raw)
		if fast, ok := recordIDFast(raw); ok && fast != full {
			t.Errorf("recordIDFast(%s) = %q, want %q (full path)", c, fast, full)
		}
	}
}

// The fast path must actually fire for the common shapes (otherwise the
// optimization is dead code).
func TestRecordIDFastFires(t *testing.T) {
	for _, c := range []string{
		`{"id":"U-1","name":"x"}`,
		`{"code":"KB-1"}`,
		`{"id":"  U-3  "}`,
	} {
		if _, ok := recordIDFast(json.RawMessage(c)); !ok {
			t.Errorf("recordIDFast(%s) did not fire", c)
		}
	}
}
