import os, tempfile, time

with tempfile.TemporaryDirectory() as folder:
    os.environ["DB_PATH"] = folder + "/test.db"
    import app
    from fastapi.testclient import TestClient

    client = TestClient(app.app)

    def call(action, **kwargs):
        result = client.post("/api/" + action, json=dict(user="test", **kwargs))
        assert result.status_code == 200, result.text
        return result.json()

    assert client.post("/api/reset", json={"user": "admin"}).status_code == 403
    start = time.perf_counter()
    from concurrent.futures import ThreadPoolExecutor

    def attempt(i):
        with app.transaction() as c:
            return app.reserve(c, "test", 1, str(i), 1)

    with app.transaction() as c:
        c.execute("UPDATE products SET stock=100 WHERE id=1")
    with ThreadPoolExecutor(20) as pool:
        outcomes = list(pool.map(attempt, range(10000)))
    assert outcomes.count("held") == 100
    with app.transaction() as c:
        assert c.execute("SELECT stock FROM products WHERE id=1").fetchone()[0] == 0
        keys = [r[0] for r in c.execute("SELECT id FROM holds")]
        for k in keys[:50]:
            app.checkout(c, "test", k)
            app.checkout(c, "test", k)
        app.expire(c, 100)
        app.expire(c, 101)
        assert (
            c.execute("SELECT count(*) FROM holds WHERE status='paid'").fetchone()[0]
            == 50
        )
        assert c.execute("SELECT stock FROM products WHERE id=1").fetchone()[0] == 50
    print(
        "10,000 reservation attempts with 20 threads, 100 held, 50 paid twice idempotently, 50 restored once"
    )
    print("Separate in-memory checkout benchmark", app.benchmark())
    print("Elapsed seconds excluding startup", round(time.perf_counter() - start, 3))

    with app.transaction() as c:
        app.seed(c)
    call("state")
    call("reserve", product=1, key="first")
    call("reserve", product=1, key="first")
    assert (
        client.post(
            "/api/reserve", json={"product": 1, "user": "changed", "key": "second"}
        ).status_code
        == 429
    )
    assert client.post("/api/launch", json={}).status_code == 403
    for i in range(5):
        other = TestClient(app.app)
        assert other.post("/api/state", json={}).json()["holds"] == []
        assert other.post("/api/checkout", json={"key": "first"}).status_code == 400
        status = other.post(
            "/api/reserve", json={"product": 1, "key": f"other-{i}"}
        ).status_code
        assert status == (200 if i < 4 else 429)
    assert next(x for x in call("state")["products"] if x["id"] == 1)["stock"] == 20
    for i in range(4):
        visitor = TestClient(app.app)
        visitor.post("/api/state", json={})
        r = visitor.post("/api/reserve", json={"product": 2, "key": f"watch-{i}"})
        assert r.status_code == (200 if i < 3 else 429)
    print("Session ownership, replay, admin and shared network quotas passed")
