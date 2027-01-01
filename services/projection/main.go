// The load profile accepts only local synthetic fixtures. It never consumes session data.
package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"
)

const topic = "sentinel-synthetic-v1"
const createTable = "CREATE TABLE IF NOT EXISTS synthetic_events (org_id UUID, event_id UUID, run_id UUID, severity UInt8, category String, provenance String) ENGINE=ReplacingMergeTree ORDER BY (org_id,run_id,event_id)"
const insertQuery = "INSERT INTO synthetic_events FORMAT JSONEachRow"

var uuid = regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

type row struct {
	Org        string `json:"org_id"`
	Event      string `json:"event_id"`
	Run        string `json:"run_id"`
	Severity   *uint8 `json:"severity"`
	Category   string `json:"category"`
	Provenance string `json:"provenance"`
}

func project(raw []byte) ([]byte, error) {
	var item row
	if json.Unmarshal(raw, &item) != nil || item.Provenance != "synthetic" || !uuid.MatchString(item.Org) || !uuid.MatchString(item.Run) || !uuid.MatchString(item.Event) || item.Severity == nil || *item.Severity > 5 {
		return nil, errors.New("invalid synthetic record")
	}
	switch item.Category {
	case "sign_in", "sign_out", "heartbeat", "app_access", "transfer", "request":
		return json.Marshal(item)
	}
	return nil, errors.New("unsupported category")
}

type sink struct{ address, password string }

func (s sink) write(ctx context.Context, query string, body []byte) error {
	req, err := http.NewRequestWithContext(ctx, "POST", s.address+"/?query="+url.QueryEscape(query), bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.SetBasicAuth("sentinel", s.password)
	resp, err := (&http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}).Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("projection status %d", resp.StatusCode)
	}
	return nil
}
func produce(ctx context.Context, client *kgo.Client, in io.Reader) error {
	scanner := bufio.NewScanner(in)
	batch := make([]*kgo.Record, 0, 500)
	for scanner.Scan() {
		data, err := project(scanner.Bytes())
		if err != nil {
			return err
		}
		batch = append(batch, &kgo.Record{Topic: topic, Value: data})
		if len(batch) == cap(batch) {
			if err = client.ProduceSync(ctx, batch...).FirstErr(); err != nil {
				return err
			}
			batch = batch[:0]
		}
	}
	if err := scanner.Err(); err != nil {
		return err
	}
	if len(batch) > 0 {
		return client.ProduceSync(ctx, batch...).FirstErr()
	}
	return nil
}
func consume(ctx context.Context, client *kgo.Client, s sink) error {
	fetch := client.PollRecords(ctx, 500)
	defer client.AllowRebalance()
	if err := fetch.Err(); err != nil {
		return err
	}
	records := fetch.Records()
	if len(records) == 0 {
		return ctx.Err()
	}
	var body bytes.Buffer
	for _, record := range records {
		data, err := project(record.Value)
		if err != nil {
			return err
		}
		body.Write(data)
		body.WriteByte('\n')
	}
	var err error
	for i := 0; i < 3; i++ {
		if err = s.write(ctx, insertQuery, body.Bytes()); err == nil {
			return client.CommitRecords(ctx, records...)
		}
		time.Sleep(time.Duration(i+1) * 100 * time.Millisecond)
	}
	return err
}
func main() {
	publish := flag.Bool("publish", false, "publish synthetic JSONL from stdin")
	flag.Parse()
	if err := run(context.Background(), *publish, os.Stdin, "127.0.0.1:9092", sink{"http://127.0.0.1:8123", os.Getenv("CLICKHOUSE_PASSWORD")}); err != nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context, publish bool, input io.Reader, broker string, s sink) error {
	opts := []kgo.Opt{kgo.SeedBrokers(broker), kgo.AllowAutoTopicCreation()}
	if !publish {
		opts = append(opts, kgo.ConsumeTopics(topic), kgo.ConsumerGroup("sentinel-projection"), kgo.DisableAutoCommit(), kgo.BlockRebalanceOnPoll())
	}
	client, err := kgo.NewClient(opts...)
	if err != nil {
		return err
	}
	defer client.Close()
	if publish {
		return produce(ctx, client, input)
	}
	if s.password == "" {
		return errors.New("set CLICKHOUSE_PASSWORD")
	}
	if err = s.write(ctx, createTable, nil); err != nil {
		return err
	}
	for {
		if err = consume(ctx, client, s); err != nil {
			return err
		}
	}
}
