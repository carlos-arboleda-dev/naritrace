from django.db import migrations


def seed_products(apps, schema_editor):
    Producto = apps.get_model('trazabilidad', 'Producto')
    Producto.objects.get_or_create(nombre='Café', defaults={'categoria': 'cafe'})
    Producto.objects.get_or_create(nombre='Cacao', defaults={'categoria': 'cacao'})


class Migration(migrations.Migration):

    dependencies = [
        ('trazabilidad', '0005_categorias_catalogo'),
    ]

    operations = [
        migrations.RunPython(seed_products, migrations.RunPython.noop),
    ]
