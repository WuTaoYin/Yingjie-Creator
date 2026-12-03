from mvp.services.creator_screenplay_routing import normalize_generated_screenplay, storyboard_from_screenplay


def test_generated_story_and_storyboard_preserve_duration_and_references():
    screenplay = normalize_generated_screenplay({"scenes": [
        {"title": "主体", "durationSeconds": 4, "action": "展示外观"},
        {"title": "细节", "durationSeconds": 7, "action": "展示盒盖"},
    ]}, {"title": "收纳器短片"})
    storyboard = storyboard_from_screenplay(screenplay, "16:9", ["ref-1"])
    assert storyboard["title"] == "收纳器短片"
    assert storyboard["totalDurationSeconds"] == 11
    assert storyboard["shots"][1]["visual"] == "展示盒盖"
    assert storyboard["shots"][1]["referenceAssetIds"] == ["ref-1"]
