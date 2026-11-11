/* Browser behavior tests; requires the real jQuery UI autocomplete widget. */
(function($) {
    "use strict";
    var tests = [];
    var fixture;
    function test(name, run) { tests.push({name: name, run: run}); }
    function equal(actual, expected) {
        if (actual === expected) { return; }
        if (typeof actual === "function" || typeof expected === "function") { throw new Error("Function identity differs"); }
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
            throw new Error(JSON.stringify(actual) + " !== " + JSON.stringify(expected));
        }
    }
    function ok(value) { if (!value) { throw new Error("Expected a truthy value"); } }
    function wait() { return new Promise(function(resolve) { setTimeout(resolve, 30); }); }
    function editor(list) { return list.tagit("instance")._tagInput; }
    function key(input, code, extra) {
        var event = $.Event("keydown", $.extend({which: code, keyCode: code}, extra));
        input.trigger(event);
        return event;
    }
    function list(options) { return $("<ul></ul>").appendTo(fixture).tagit(options || {}); }
    function cleanup() {
        fixture.find("ul, ol, input, div").each(function() {
            if ($(this).tagit("instance")) { $(this).tagit("destroy"); }
        });
        fixture.off(".test").empty();
    }

    test("default initialization is chainable and isolates multiple instances", function() {
        var nodes = $("<ul></ul><ul></ul>").appendTo(fixture);
        var options = {availableTags: ["one", "two"], initial: ["one"]};
        equal(nodes.tagit(options), nodes);
        nodes.eq(0).tagit("createTag", "two");
        equal(nodes.eq(0).tagit("assignedTags"), ["one", "two"]);
        equal(nodes.eq(1).tagit("assignedTags"), ["one"]);
        equal(options.availableTags, ["one", "two"]);
        equal(options.initial, ["one"]);
        ok(!Object.prototype.hasOwnProperty.call(window, "tag_input"));
        ok(!Object.prototype.hasOwnProperty.call(window, "n"));
    });

    test("generated names and hostile labels remain literal form data", function() {
        var value = '<img src=x onerror="window.tagitInjected=true"> & "quoted"';
        var name = 'labels["data"]';
        var tags = list({name: name, startingTags: [value], animate: false});
        equal(tags.find("img").length, 0);
        equal(tags.find(".tagit-label").text(), value);
        equal(fixture.serializeArray(), [{name: name, value: value}]);
        equal(window.tagitInjected, undefined);
        tags.tagit("option", "name", null);
        tags.tagit("option", {itemName: "article", fieldName: "topics"});
        equal(fixture.serializeArray(), [{name: "article[topics][]", value: value}]);
        tags.tagit("removeAll");
        equal(fixture.serializeArray(), []);
    });

    test("initial aliases, markup and blur share normalization without prototype changes", async function() {
        var trimBefore = String.prototype.trim;
        var tags = $("<ul><li><em>markup</em></li></ul>").appendTo(fixture)
            .tagit({initial: [" first ", "markup"], startingTags: ["second", "", "first"]});
        equal(tags.tagit("assignedTags"), ["markup", "first", "second"]);
        equal(tags.find("em").length, 0);
        editor(tags).val("  third,,, ").trigger("blur");
        await wait();
        equal(tags.tagit("assignedTags"), ["markup", "first", "second", "third"]);
        equal(String.prototype.trim, trimBefore);
    });

    test("single input preserves its name, combines seeds and restores edited value on destroy", function() {
        var input = $("<input name='topics' value='one,two'>").css("display", "inline-block").appendTo(fixture);
        input.tagit({initial: ["three"], startingTags: ["one", "four"]});
        equal(input.tagit("assignedTags"), ["one", "two", "three", "four"]);
        equal(fixture.serializeArray(), [{name: "topics", value: "one,two,three,four"}]);
        equal(input.tagit("createTag", "a,b"), false);
        input.tagit("createTag", "five");
        input.tagit("destroy");
        equal(input.val(), "one,two,three,four,five");
        equal(input[0].style.display, "inline-block");
        equal(fixture.find("ul").length, 0);
    });

    test("generated and external single fields synchronize actual input nodes", function() {
        var generated = list({singleField: true, fieldName: "tags", initial: ["one", "two"], animate: false});
        equal(fixture.find("input[type=hidden]").length, 1);
        equal(fixture.serializeArray(), [{name: "tags", value: "one,two"}]);
        generated.tagit("removeTag", generated.children(".tagit-choice").first(), false);
        equal(generated.tagit("assignedTags"), ["two"]);
        equal(fixture.serializeArray(), [{name: "tags", value: "two"}]);
        generated.tagit("destroy");
        var field = $("<input name='external' value='stored|value'>").appendTo(fixture);
        var external = list({singleField: true, singleFieldNode: field, singleFieldDelimiter: "|", initial: ["seed"]});
        equal(external.tagit("assignedTags"), ["stored", "value", "seed"]);
        ok(field.is(":visible"));
        editor(external).val("bad|value"); key(editor(external), 13);
        equal(editor(external).val(), "bad|value");
        equal(field.val(), "stored|value|seed");
        external.tagit("removeAll");
        equal(field.val(), "");
        external.tagit("destroy");
        ok(field.is(":visible"));
        field.prop("disabled", true);
        var disabledField = list({singleField: true, singleFieldNode: field, initial: ["kept"]});
        ok(field.prop("disabled"));
        equal(fixture.serializeArray(), []);
        disabledField.tagit("destroy");
        ok(field.prop("disabled"));
    });

    test("case-insensitive duplicates and animated removal commit values once", function() {
        var removed = [];
        var tags = list({caseSensitive: false, initial: ["One", "one", "Two"], onTagRemoved: function(_, tag) {
            removed.push($(this).tagit("tagLabel", tag));
        }});
        equal(tags.tagit("assignedTags"), ["One", "Two"]);
        var first = tags.children(".tagit-choice").first();
        tags.tagit("removeTag", first);
        equal(tags.tagit("assignedTags"), ["Two"]);
        equal(fixture.serializeArray(), [{name: "item[tags][]", value: "Two"}]);
        equal(tags.tagit("removeTag", first), false);
        tags.tagit("removeAll");
        equal(tags.tagit("assignedTags"), []);
        equal(removed, ["One", "Two"]);
        var other = list({initial: ["foreign"]});
        equal(tags.tagit("removeTag", other.children(".tagit-choice")), false);
        equal(other.tagit("assignedTags"), ["foreign"]);
    });

    test("keyboard delimiters, quoted spaces, composition and backspace confirmation", function() {
        var tags = list({removeConfirmation: true, animate: false});
        var input = editor(tags);
        $.each([13, 188, 32, 9], function(index, code) { input.val("tag" + index); key(input, code); });
        equal(tags.tagit("assignedTags"), ["tag0", "tag1", "tag2", "tag3"]);
        input.val('"two');
        ok(!key(input, 32).isDefaultPrevented());
        input.val('"two words"'); key(input, 13);
        input.val("composition");
        ok(!key(input, 13, {isComposing: true}).isDefaultPrevented());
        equal(input.val(), "composition");
        input.val(""); key(input, 8);
        equal(tags.tagit("assignedTags").length, 5);
        key(input, 8);
        equal(tags.tagit("assignedTags").length, 4);
        tags.tagit("option", "allowSpaces", true);
        input.val("unquoted words"); ok(!key(input, 32).isDefaultPrevented());
        key(input, 13);
        equal(tags.tagit("assignedTags").slice(-1), ["unquoted words"]);

        var beforeLayoutInput = tags.tagit("assignedTags");
        input.val("retained text");
        ok(!key(input, 188, {key: "б"}).isDefaultPrevented());
        equal(input.val(), "retained text");
        equal(tags.tagit("assignedTags"), beforeLayoutInput);
        input.val("modern comma");
        ok(key(input, 186, {key: ","}).isDefaultPrevented());
        equal(input.val(), "");
        equal(tags.tagit("assignedTags"), beforeLayoutInput.concat(["modern comma"]));
    });

    test("autocomplete forwards options without mutating callers and composes cancellable select", function() {
        var seen = [];
        var source = function(_, respond) { respond(["result"]); };
        var options = {availableTags: ["fallback"], minLength: 2, delay: 20, autocomplete: {
            source: source, minLength: 0, delay: 0,
            select: function(_, ui) { seen.push([this.tagName, ui.item.value]); return ui.item.value !== "blocked"; }
        }};
        var tags = list(options);
        var input = editor(tags);
        equal(input.autocomplete("option", "source"), source);
        equal(input.autocomplete("option", "minLength"), 0);
        equal(input.autocomplete("option", "delay"), 0);
        var select = input.autocomplete("option", "select");
        select.call(input[0], $.Event("autocompleteselect"), {item: {value: "blocked"}});
        equal(tags.tagit("assignedTags"), []);
        // Native Enter can already have been prevented by the autocomplete keyboard handler.
        var prevented = $.Event("autocompleteselect"); prevented.preventDefault();
        select.call(input[0], prevented, {item: {value: "accepted"}});
        equal(tags.tagit("assignedTags"), ["accepted"]);
        equal(input.val(), "");
        equal(seen, [["INPUT", "blocked"], ["INPUT", "accepted"]]);
        equal(options.availableTags, ["fallback"]);
        equal(options.minLength, 2);
        equal(options.autocomplete.source, source);
    });

    test("default suggestions retain substring matching and exclude assigned values", function() {
        var tags = list({availableTags: ["javascript", "java", "ruby"], initial: ["java"]});
        var source = editor(tags).autocomplete("option", "source");
        var choices;
        source({term: "script"}, function(items) { choices = items; });
        equal(choices, ["javascript"]);
        source({term: "java"}, function(items) { choices = items; });
        equal(choices, ["javascript"]);
    });

    test("mouse selection across blur neither adds a prefix nor removes a previous tag", async function() {
        var tags = list({initial: ["previous"], availableTags: ["python"], delay: 0, minLength: 0, animate: false});
        var input = editor(tags).trigger("focus").val("py");
        input.autocomplete("search", "py");
        var choice = input.autocomplete("widget").find(".ui-menu-item-wrapper").first();
        ok(choice.length);
        choice.trigger("mousedown"); input.trigger("blur"); await wait();
        equal(tags.tagit("assignedTags"), ["previous"]);
        // A synthetic click can hit a hidden node; native mouse-up cannot.
        ok(input.autocomplete("widget").is(":visible"));
        ok(choice[0].isConnected);
        choice.trigger("mouseup").trigger("click"); await wait();
        equal(tags.tagit("assignedTags"), ["previous", "python"]);
        tags.tagit("destroy");

        var selections = 0;
        var cancelled = list({initial: ["previous"], availableTags: ["python"], delay: 0, minLength: 0,
            autocomplete: {select: function() { selections++; return false; }}});
        var cancelledInput = editor(cancelled).trigger("focus").val("py");
        cancelledInput.autocomplete("search", "py");
        var cancelledChoice = cancelledInput.autocomplete("widget").find(".ui-menu-item-wrapper").first();
        cancelledChoice.trigger("mousedown"); cancelledInput.trigger("blur"); await wait();
        ok(cancelledInput.autocomplete("widget").is(":visible"));
        cancelledChoice.trigger("mouseup").trigger("click"); await wait();
        equal(selections, 1);
        equal(cancelled.tagit("assignedTags"), ["previous"]);
        equal(cancelledInput.val(), "py");
        cancelled.tagit("destroy");

        for (var abortEvent of ["mouseup", "pointercancel"]) {
            var changes = 0;
            var abandoned = list({initial: ["previous"], availableTags: ["python"], delay: 0, minLength: 0,
                autocomplete: {change: function() { changes++; }}});
            var abandonedInput = editor(abandoned).trigger("focus").val("py");
            abandonedInput.autocomplete("search", "py");
            var abandonedChoice = abandonedInput.autocomplete("widget").find(".ui-menu-item-wrapper").first();
            abandonedChoice.trigger("mousedown"); abandonedInput.trigger("blur"); await wait();
            ok(abandonedInput.autocomplete("widget").is(":visible"));
            $(document.body).trigger(abortEvent); await wait();
            equal(abandoned.tagit("assignedTags"), ["previous", "py"]);
            equal(changes, 1);
            ok(!abandonedInput.autocomplete("widget").is(":visible"));
            abandoned.tagit("destroy");
        }

        var retired = list({initial: ["previous"], availableTags: ["python"], delay: 0, minLength: 0});
        var retiredInput = editor(retired).trigger("focus").val("py");
        retiredInput.autocomplete("search", "py");
        var retiredMenu = retiredInput.autocomplete("widget");
        retiredMenu.find(".ui-menu-item-wrapper").first().trigger("mousedown");
        retiredInput.trigger("blur"); await wait();
        ok(retiredMenu.is(":visible"));
        $(document.body).trigger("mouseup");
        retired.tagit("destroy");
        retired.tagit({startingTags: ["replacement"]}); await wait();
        equal(retired.tagit("assignedTags"), ["replacement"]);
        ok(!retiredMenu[0].isConnected);
        retired.tagit("destroy");

        var disabled = list({initial: ["previous"], availableTags: ["python"], delay: 0, minLength: 0});
        var disabledInput = editor(disabled).trigger("focus").val("py");
        disabledInput.autocomplete("search", "py");
        disabledInput.autocomplete("widget").find(".ui-menu-item-wrapper").first().trigger("mousedown");
        disabledInput.trigger("blur"); await wait();
        disabled.tagit("option", "disabled", true);
        $(document.body).trigger("mouseup"); await wait();
        equal(disabled.tagit("assignedTags"), ["previous"]);
        equal(disabledInput.val(), "py");
        ok(!disabledInput.autocomplete("widget").is(":visible"));
    });

    test("form submission commits pending input before serialization", function() {
        var tags = list();
        editor(tags).val("pending");
        var values;
        fixture.one("submit.test", function(event) { event.preventDefault(); values = fixture.serializeArray(); });
        fixture.trigger("submit");
        equal(values, [{name: "item[tags][]", value: "pending"}]);
    });

    test("destroy restores list markup, retires pending blur, removes menus and permits reinitialization", async function() {
        var tags = $("<ul class='original'><li>original</li></ul>").appendTo(fixture).tagit();
        var input = editor(tags).val("pending").trigger("blur");
        tags.tagit("destroy"); await wait();
        equal(tags.attr("class"), "original");
        equal(tags.children("li").map(function() { return $(this).text(); }).get(), ["original"]);
        equal($(".ui-autocomplete").length, 0);
        tags.tagit({startingTags: ["new"]});
        equal(tags.tagit("assignedTags"), ["original", "new"]);
        tags.tagit("option", "disabled", true);
        ok(editor(tags).prop("disabled"));
        equal(fixture.serializeArray(), []);
        input.val("retired").trigger("blur"); await wait();
        equal(tags.tagit("assignedTags"), ["original", "new"]);
    });

    $(async function() {
        fixture = $("#fixture");
        var results = {passed: 0, failed: 0, failures: [], total: tests.length};
        for (var index = 0; index < tests.length; index++) {
            var entry = tests[index];
            try {
                cleanup();
                await entry.run();
                results.passed++;
                $("<li></li>").text("PASS: " + entry.name).appendTo("#test-results");
            } catch (error) {
                results.failed++;
                results.failures.push({name: entry.name, error: String(error)});
                $("<li></li>").text("FAIL: " + entry.name + ": " + error).appendTo("#test-results");
            }
        }
        cleanup();
        window.tagitTestResults = results;
        document.title = "Tag-it: " + results.passed + "/" + results.total + " passed";
    });
})(jQuery);
