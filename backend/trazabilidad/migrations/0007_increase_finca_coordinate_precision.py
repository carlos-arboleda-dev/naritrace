from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('trazabilidad', '0006_seed_platform_products'),
    ]

    operations = [
        migrations.AlterField(
            model_name='finca',
            name='latitud',
            field=models.DecimalField(blank=True, decimal_places=12, max_digits=18, null=True, verbose_name='Latitud'),
        ),
        migrations.AlterField(
            model_name='finca',
            name='longitud',
            field=models.DecimalField(blank=True, decimal_places=12, max_digits=18, null=True, verbose_name='Longitud'),
        ),
    ]
