CREATE INDEX event_alerts_by_evidence ON alert_events(org_id,event_id,alert_id);
CREATE INDEX stream_latest ON events(org_id,(provenance='authorized') DESC,received_at DESC,event_id DESC);
