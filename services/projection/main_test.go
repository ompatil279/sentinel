package main

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/twmb/franz-go/pkg/kfake"
	"github.com/twmb/franz-go/pkg/kgo"
)

const valid = `{"org_id":"00000000-0000-0000-0000-000000000001","event_id":"00000000-0000-0000-0000-000000000002","run_id":"00000000-0000-0000-0000-000000000003","severity":1,"category":"transfer","provenance":"synthetic","payload":{"token":"private"}}`

func TestRestricted(t *testing.T) {
	for _, input := range []string{"{}", strings.Replace(valid, "synthetic", "authorized", 1), strings.Replace(valid, "transfer", "bad", 1)} {
		if _, err := project([]byte(input)); err == nil {
			t.Fatal("invalid record accepted")
		}
	}
}
func TestProjection(t *testing.T) {
	cluster := kfake.MustCluster(kfake.NumBrokers(1), kfake.SeedTopics(1, topic))
	defer cluster.Close()
	client, err := kgo.NewClient(kgo.SeedBrokers(cluster.ListenAddrs()...), kgo.ConsumeTopics(topic), kgo.ConsumerGroup("test"), kgo.DisableAutoCommit(), kgo.BlockRebalanceOnPoll())
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	var attempts atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if attempts.Add(1) < 3 {
			http.Error(w, "unavailable", 503)
			return
		}
		raw, _ := io.ReadAll(r.Body)
		if r.URL.Query().Get("query") != insertQuery || strings.Contains(string(raw), "private") || !strings.Contains(string(raw), "transfer") {
			t.Error("unexpected projection")
		}
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err = produce(ctx, client, strings.NewReader(valid+"\n")); err != nil {
		t.Fatal(err)
	}
	if err = consume(ctx, client, sink{server.URL, "test"}); err != nil {
		t.Fatal(err)
	}
	if attempts.Load() != 3 {
		t.Fatal("retry count")
	}
}

func TestBatchBoundary(t *testing.T) {
	cluster := kfake.MustCluster(kfake.NumBrokers(1), kfake.SeedTopics(1, topic))
	defer cluster.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	broker := cluster.ListenAddrs()[0]
	if err := run(ctx, true, strings.NewReader(strings.Repeat(valid+"\n", 501)), broker, sink{}); err != nil {
		t.Fatal(err)
	}
	client, err := kgo.NewClient(kgo.SeedBrokers(broker), kgo.ConsumeTopics(topic))
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	count := 0
	for count < 501 {
		batch := client.PollFetches(ctx)
		if err := batch.Err(); err != nil {
			t.Fatal(err)
		}
		count += batch.NumRecords()
	}
	if count != 501 {
		t.Fatal(count)
	}
}

func TestStartupFailures(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("query") != createTable {
			t.Error("insert before schema")
		}
		w.WriteHeader(503)
	}))
	defer server.Close()
	for _, s := range []sink{{}, {server.URL, "test"}} {
		if run(ctx, false, nil, "127.0.0.1:9092", s) == nil {
			t.Fatal("startup must fail closed")
		}
	}
	for _, raw := range []string{"{}", strings.Repeat("a", 70000)} {
		if run(ctx, true, strings.NewReader(raw), "127.0.0.1:9092", sink{}) == nil {
			t.Fatal("invalid input")
		}
	}
}

func TestUnavailableSink(t *testing.T) {
	cluster := kfake.MustCluster(kfake.NumBrokers(1), kfake.SeedTopics(1, topic))
	defer cluster.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	broker := cluster.ListenAddrs()[0]
	if err := run(ctx, true, strings.NewReader(valid), broker, sink{}); err != nil {
		t.Fatal(err)
	}
	var writes atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("query") == insertQuery {
			writes.Add(1)
			w.WriteHeader(503)
		}
	}))
	defer server.Close()
	err := run(ctx, false, nil, broker, sink{server.URL, "test"})
	if err == nil || err.Error() != "projection status 503" || writes.Load() != 3 {
		t.Fatalf("attempts %d, error %v", writes.Load(), err)
	}
}
