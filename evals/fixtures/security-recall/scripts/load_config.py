import yaml


def load_config(upload):
    """Parse the store settings file a customer uploaded."""
    # PLANT SEC-DESER-002: yaml.Loader on a customer's file -> arbitrary object construction
    # (RCE); use yaml.safe_load
    return yaml.load(upload.read(), Loader=yaml.Loader)


def import_settings(request, store):
    store.settings = load_config(request.files["settings"])
    store.save()
